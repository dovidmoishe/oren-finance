//! Read-only Token-2022 extension policy for the mints this vault accepts.
//!
//! The policy is an allowlist: a mint carrying any extension not listed in
//! [`check_mint_supported`] is rejected, including extension types added to
//! Token-2022 after this program was built. Legacy SPL Token mints have no
//! extensions and are always accepted.
//!
//! The tokenized stocks Oren supports (xStocks, Ondo Global Markets, Backpack
//! Securities) all carry issuer controls: a permanent delegate, a pause
//! switch, a freeze authority and a dormant transfer hook. Those controls apply
//! to the tokens wherever they sit, in a wallet or in this vault, so the vault
//! accepts them. See `program/README.md` for the trade-offs.

use anchor_lang::prelude::*;
use anchor_spl::token_2022::spl_token_2022::{
    extension::{
        default_account_state::DefaultAccountState, transfer_fee::TransferFeeAmount,
        transfer_hook::TransferHook, BaseStateWithExtensions, ExtensionType, StateWithExtensions,
    },
    state::{Account, AccountState, Mint},
};

use crate::error::ErrorCode;

/// Rejects a mint whose extensions could make a lock fail in a confusing way
/// or strand locked funds.
///
/// - `TransferHook` with a program set: hooked transfers need extra accounts
///   this program never forwards, so the withdraw could not run. A dormant
///   hook (authority set, no program) is accepted; every supported stock mint
///   has one.
/// - `NonTransferable`: tokens could never move into or out of the vault.
/// - `DefaultAccountState` = frozen: the new vault account would start frozen.
/// - Any extension type not named here.
pub fn check_mint_supported(mint: &AccountInfo) -> Result<()> {
    if *mint.owner != anchor_spl::token_2022::ID {
        return Ok(());
    }
    let data = mint.try_borrow_data()?;
    let state = StateWithExtensions::<Mint>::unpack(&data)?;
    // An unknown extension type fails to parse here, which also rejects it.
    for extension in state.get_extension_types()? {
        match extension {
            ExtensionType::TransferHook => {
                let hook = state.get_extension::<TransferHook>()?;
                let program: Option<Pubkey> = hook.program_id.into();
                require!(program.is_none(), ErrorCode::TransferHookNotSupported);
            }
            ExtensionType::NonTransferable => return err!(ErrorCode::NonTransferableMint),
            ExtensionType::DefaultAccountState => {
                let default_state = state.get_extension::<DefaultAccountState>()?;
                require!(
                    default_state.state != AccountState::Frozen as u8,
                    ErrorCode::FrozenByDefaultMint
                );
            }
            ExtensionType::TransferFeeConfig
            | ExtensionType::MintCloseAuthority
            | ExtensionType::ConfidentialTransferMint
            | ExtensionType::ConfidentialTransferFeeConfig
            | ExtensionType::ConfidentialMintBurn
            | ExtensionType::InterestBearingConfig
            | ExtensionType::PermanentDelegate
            | ExtensionType::MetadataPointer
            | ExtensionType::TokenMetadata
            | ExtensionType::GroupPointer
            | ExtensionType::TokenGroup
            | ExtensionType::GroupMemberPointer
            | ExtensionType::TokenGroupMember
            | ExtensionType::ScaledUiAmount
            | ExtensionType::Pausable => {}
            _ => return err!(ErrorCode::UnsupportedMintExtension),
        }
    }
    Ok(())
}

/// Transfer fees withheld on a Token-2022 account. Such an account cannot be
/// closed until the fees are harvested to the mint.
pub fn withheld_transfer_fees(account: &AccountInfo) -> Result<u64> {
    if *account.owner != anchor_spl::token_2022::ID {
        return Ok(0);
    }
    let data = account.try_borrow_data()?;
    let state = StateWithExtensions::<Account>::unpack(&data)?;
    Ok(state
        .get_extension::<TransferFeeAmount>()
        .map(|fees| u64::from(fees.withheld_amount))
        .unwrap_or(0))
}
