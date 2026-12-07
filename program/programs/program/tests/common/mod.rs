// Each test binary uses a different subset of these helpers.
#![allow(dead_code)]

use {
    anchor_lang::{
        prelude::Pubkey,
        solana_program::{instruction::Instruction, system_program},
        AccountDeserialize, AnchorDeserialize, Discriminator, InstructionData, ToAccountMetas,
    },
    anchor_spl::token_2022::spl_token_2022::{
        extension::{
            transfer_fee::instruction::initialize_transfer_fee_config, ExtensionType,
            StateWithExtensions,
        },
        instruction::{initialize_mint2, mint_to},
        state::{Account as Token2022Account, Mint as Token2022Mint},
    },
    base64::{engine::general_purpose::STANDARD as BASE64, Engine},
    litesvm::LiteSVM,
    litesvm_token::{get_spl_account, CreateAssociatedTokenAccount, CreateMint, TOKEN_ID},
    solana_account::Account,
    solana_clock::Clock,
    solana_keypair::Keypair,
    solana_message::{Message, VersionedMessage},
    solana_native_token::LAMPORTS_PER_SOL,
    solana_signer::Signer,
    solana_transaction::versioned::VersionedTransaction,
    spl_token_interface::state::Account as SplTokenAccount,
};

pub const TOKEN_DECIMALS: u8 = 6;
pub const LOCK_AMOUNT: u64 = 1_000_000;
pub const INITIAL_MINT_AMOUNT: u64 = 10 * LOCK_AMOUNT;

/// Token-2022 program id.
pub const TOKEN_2022_ID: Pubkey =
    Pubkey::from_str_const("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");

/// Token-2022 extension type numbers used to hand-build mints.
pub mod extension_type {
    pub const DEFAULT_ACCOUNT_STATE: u16 = 6;
    pub const NON_TRANSFERABLE: u16 = 9;
    pub const PERMANENT_DELEGATE: u16 = 12;
    pub const TRANSFER_HOOK: u16 = 14;
    /// Not a Token-2022 extension; stands in for one added after this build.
    pub const UNKNOWN: u16 = 900;
}

/// Mainnet mint accounts of real tokenized stocks, captured December 2026.
/// Both carry a permanent delegate (xStocks only), pause switch, freeze
/// authority, scaled UI amount, confidential transfer config and a dormant
/// transfer hook.
pub const AAPLX_MINT: &[u8] = include_bytes!("../fixtures/aaplx-mint.bin");
pub const AAPLON_MINT: &[u8] = include_bytes!("../fixtures/aaplon-mint.bin");

pub fn setup_svm() -> LiteSVM {
    let program_id = program::id();
    let mut svm = LiteSVM::new();
    let bytes = include_bytes!(concat!(
        env!("CARGO_TARGET_TMPDIR"),
        "/../deploy/program.so"
    ));
    svm.add_program(program_id, bytes).unwrap();
    svm
}

pub struct TestContext {
    pub svm: LiteSVM,
    pub program_id: Pubkey,
    pub user: Keypair,
    pub mint: Pubkey,
    pub user_token_account: Pubkey,
    pub token_program: Pubkey,
    /// Logs of the last successful transaction.
    pub last_logs: Vec<String>,
}

impl TestContext {
    fn empty(token_program: Pubkey) -> Self {
        let mut svm = setup_svm();
        let user = Keypair::new();
        svm.airdrop(&user.pubkey(), 10 * LAMPORTS_PER_SOL).unwrap();
        Self {
            svm,
            program_id: program::id(),
            user,
            mint: Pubkey::default(),
            user_token_account: Pubkey::default(),
            token_program,
            last_logs: Vec::new(),
        }
    }

    /// A legacy SPL Token mint and a funded user token account.
    pub fn new() -> Self {
        let mut ctx = Self::empty(TOKEN_ID);
        ctx.mint = CreateMint::new(&mut ctx.svm, &ctx.user)
            .authority(&ctx.user.pubkey())
            .decimals(TOKEN_DECIMALS)
            .send()
            .unwrap();
        ctx.fund_user();
        ctx
    }

    /// A Token-2022 mint with a transfer fee, created through the real
    /// Token-2022 program.
    pub fn with_transfer_fee_mint(fee_basis_points: u16) -> Self {
        let mut ctx = Self::empty(TOKEN_2022_ID);
        let mint = Keypair::new().pubkey();
        let len = ExtensionType::try_calculate_account_len::<Token2022Mint>(&[
            ExtensionType::TransferFeeConfig,
        ])
        .unwrap();
        ctx.set_token_2022_account(mint, vec![0u8; len]);
        let authority = ctx.user.pubkey();
        let instructions = [
            initialize_transfer_fee_config(
                &TOKEN_2022_ID,
                &mint,
                Some(&authority),
                Some(&authority),
                fee_basis_points,
                u64::MAX,
            )
            .unwrap(),
            initialize_mint2(&TOKEN_2022_ID, &mint, &authority, None, TOKEN_DECIMALS).unwrap(),
        ];
        ctx.send_tx(&instructions).unwrap();
        ctx.mint = mint;
        ctx.fund_user();
        ctx
    }

    /// A real mainnet stock mint, with its mint authority handed to the test
    /// user so the test can mint a balance. Every other byte is unchanged.
    pub fn with_mainnet_mint(mint_account: &[u8]) -> Self {
        let mut ctx = Self::empty(TOKEN_2022_ID);
        let mint = Keypair::new().pubkey();
        let mut data = mint_account.to_vec();
        data[0..4].copy_from_slice(&1u32.to_le_bytes());
        data[4..36].copy_from_slice(ctx.user.pubkey().as_ref());
        ctx.set_token_2022_account(mint, data);
        ctx.mint = mint;
        ctx.fund_user();
        ctx
    }

    /// A Token-2022 mint with the given raw extension TLV entries, and a
    /// funded user token account, written straight into the SVM. Use it for
    /// mints the program must reject before any transfer runs.
    pub fn with_raw_token_2022_mint(extensions: &[(u16, Vec<u8>)]) -> Self {
        let mut ctx = Self::empty(TOKEN_2022_ID);
        let user = ctx.user.pubkey();
        let mint = Keypair::new().pubkey();
        let user_token_account = Keypair::new().pubkey();

        // Base mint (82 bytes), padded to 165, AccountType::Mint, then TLVs.
        let mut mint_data = vec![0u8; 166];
        mint_data[0..4].copy_from_slice(&1u32.to_le_bytes());
        mint_data[4..36].copy_from_slice(user.as_ref());
        mint_data[36..44].copy_from_slice(&INITIAL_MINT_AMOUNT.to_le_bytes());
        mint_data[44] = TOKEN_DECIMALS;
        mint_data[45] = 1;
        mint_data[165] = 1;
        for (kind, value) in extensions {
            mint_data.extend_from_slice(&kind.to_le_bytes());
            mint_data.extend_from_slice(&(value.len() as u16).to_le_bytes());
            mint_data.extend_from_slice(value);
        }

        // Base token account (165 bytes): mint, owner, amount, state.
        let mut account_data = vec![0u8; 165];
        account_data[0..32].copy_from_slice(mint.as_ref());
        account_data[32..64].copy_from_slice(user.as_ref());
        account_data[64..72].copy_from_slice(&INITIAL_MINT_AMOUNT.to_le_bytes());
        account_data[108] = 1;

        ctx.set_token_2022_account(mint, mint_data);
        ctx.set_token_2022_account(user_token_account, account_data);
        ctx.mint = mint;
        ctx.user_token_account = user_token_account;
        ctx
    }

    /// A Token-2022 mint whose transfer hook points at a program.
    pub fn with_transfer_hook_mint() -> Self {
        let mut hook = Keypair::new().pubkey().to_bytes().to_vec();
        hook.extend_from_slice(Keypair::new().pubkey().as_ref());
        Self::with_raw_token_2022_mint(&[(extension_type::TRANSFER_HOOK, hook)])
    }

    fn set_token_2022_account(&mut self, address: Pubkey, data: Vec<u8>) {
        let lamports = self.svm.minimum_balance_for_rent_exemption(data.len());
        self.svm
            .set_account(
                address,
                Account {
                    lamports,
                    data,
                    owner: TOKEN_2022_ID,
                    executable: false,
                    rent_epoch: 0,
                },
            )
            .unwrap();
    }

    fn fund_user(&mut self) {
        self.user_token_account =
            CreateAssociatedTokenAccount::new(&mut self.svm, &self.user, &self.mint)
                .owner(&self.user.pubkey())
                .token_program_id(&self.token_program)
                .send()
                .unwrap();
        let mint_to = mint_to(
            &self.token_program,
            &self.mint,
            &self.user_token_account,
            &self.user.pubkey(),
            &[],
            INITIAL_MINT_AMOUNT,
        )
        .unwrap();
        self.send_tx(&[mint_to]).unwrap();
    }

    pub fn lockbox_pda(&self) -> (Pubkey, u8) {
        Pubkey::find_program_address(
            &[b"lockbox", self.user.pubkey().as_ref(), self.mint.as_ref()],
            &self.program_id,
        )
    }

    pub fn token_vault_pda(&self, lockbox: &Pubkey) -> (Pubkey, u8) {
        Pubkey::find_program_address(&[b"token_vault", lockbox.as_ref()], &self.program_id)
    }

    pub fn vault_address(&self) -> Pubkey {
        self.token_vault_pda(&self.lockbox_pda().0).0
    }

    pub fn send_lock_tokens(&mut self, amount: u64, unlock_time: i64) -> Result<(), String> {
        let (lockbox, _) = self.lockbox_pda();
        let (token_vault, _) = self.token_vault_pda(&lockbox);

        let instruction = Instruction::new_with_bytes(
            self.program_id,
            &program::instruction::LockTokens {
                amount,
                unlock_time,
            }
            .data(),
            program::accounts::LockTokens {
                user: self.user.pubkey(),
                token_mint: self.mint,
                user_token_account: self.user_token_account,
                lockbox,
                token_vault,
                system_program: system_program::ID,
                token_program: self.token_program,
            }
            .to_account_metas(None),
        );

        self.send_tx(&[instruction])
    }

    pub fn send_top_up_vault(&mut self, amount: u64) -> Result<(), String> {
        let (lockbox, _) = self.lockbox_pda();
        let (token_vault, _) = self.token_vault_pda(&lockbox);

        let instruction = Instruction::new_with_bytes(
            self.program_id,
            &program::instruction::TopUpVault { amount }.data(),
            program::accounts::TopUpVault {
                user: self.user.pubkey(),
                token_mint: self.mint,
                user_token_account: self.user_token_account,
                lockbox,
                token_vault,
                token_program: self.token_program,
            }
            .to_account_metas(None),
        );

        self.send_tx(&[instruction])
    }

    pub fn send_withdraw_tokens(&mut self) -> Result<(), String> {
        let (lockbox, _) = self.lockbox_pda();
        let (token_vault, _) = self.token_vault_pda(&lockbox);

        let instruction = Instruction::new_with_bytes(
            self.program_id,
            &program::instruction::WithdrawTokens {}.data(),
            program::accounts::WithdrawTokens {
                user: self.user.pubkey(),
                token_mint: self.mint,
                user_token_account: self.user_token_account,
                lockbox,
                token_vault,
                token_program: self.token_program,
            }
            .to_account_metas(None),
        );

        self.send_tx(&[instruction])
    }

    fn send_tx(&mut self, instructions: &[Instruction]) -> Result<(), String> {
        let blockhash = self.svm.latest_blockhash();
        let msg = Message::new_with_blockhash(instructions, Some(&self.user.pubkey()), &blockhash);
        let tx =
            VersionedTransaction::try_new(VersionedMessage::Legacy(msg), &[&self.user]).unwrap();
        let meta = self
            .svm
            .send_transaction(tx)
            .map_err(|failure| format!("{failure:?}"))?;
        self.last_logs = meta.logs;
        Ok(())
    }

    /// Anchor events of type `E` in the last successful transaction's logs.
    pub fn events<E: AnchorDeserialize + Discriminator>(&self) -> Vec<E> {
        self.last_logs
            .iter()
            .filter_map(|line| line.strip_prefix("Program data: "))
            .filter_map(|encoded| BASE64.decode(encoded).ok())
            .filter(|bytes| bytes.starts_with(E::DISCRIMINATOR))
            .map(|bytes| E::deserialize(&mut &bytes[E::DISCRIMINATOR.len()..]).unwrap())
            .collect()
    }

    fn token_amount(&self, address: &Pubkey) -> u64 {
        if self.token_program == TOKEN_2022_ID {
            let account = self.svm.get_account(address).unwrap();
            StateWithExtensions::<Token2022Account>::unpack(&account.data)
                .unwrap()
                .base
                .amount
        } else {
            get_spl_account::<SplTokenAccount>(&self.svm, address)
                .unwrap()
                .amount
        }
    }

    pub fn user_token_balance(&self) -> u64 {
        self.token_amount(&self.user_token_account)
    }

    pub fn vault_balance(&self) -> u64 {
        self.token_amount(&self.vault_address())
    }

    pub fn lockbox_state(&self) -> program::state::LockBoxState {
        let (lockbox, _) = self.lockbox_pda();
        let account = self.svm.get_account(&lockbox).unwrap();
        let mut data: &[u8] = &account.data;
        program::state::LockBoxState::try_deserialize(&mut data).unwrap()
    }

    /// True while the account holds lamports (closed accounts are purged).
    pub fn account_exists(&self, address: &Pubkey) -> bool {
        self.svm
            .get_account(address)
            .is_some_and(|account| account.lamports > 0)
    }

    pub fn lockbox_exists(&self) -> bool {
        self.account_exists(&self.lockbox_pda().0)
    }

    pub fn vault_exists(&self) -> bool {
        self.account_exists(&self.vault_address())
    }

    pub fn user_lamports(&self) -> u64 {
        self.svm.get_account(&self.user.pubkey()).unwrap().lamports
    }

    /// Fresh blockhash so an identical transaction is not rejected as a duplicate.
    pub fn next_blockhash(&mut self) {
        self.svm.expire_blockhash();
    }

    pub fn warp_past_unlock(&mut self, unlock_time: i64) {
        let mut clock: Clock = self.svm.get_sysvar();
        clock.unix_timestamp = unlock_time + 1;
        self.svm.set_sysvar(&clock);
    }

    pub fn future_unlock_time(&self, offset_secs: i64) -> i64 {
        let clock: Clock = self.svm.get_sysvar();
        clock.unix_timestamp + offset_secs
    }
}
