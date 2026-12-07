//! `cargo run --manifest-path program/tools/idl/Cargo.toml` writes the IDL.
//! `... -- --check` fails when the committed IDL differs from the source.

use std::{env, fs, path::PathBuf, process::ExitCode};

use anchor_lang_idl::build::IdlBuilder;

fn main() -> anyhow::Result<ExitCode> {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../..")
        .canonicalize()?;
    let program = root.join("programs/program");
    let output = root.join("idl/program.json");
    let check = env::args().any(|arg| arg == "--check");

    // The builder re-runs cargo with `+$RUSTUP_TOOLCHAIN` when the variable is
    // set, and rustup sets it for child processes. The program directory's
    // rust-toolchain.toml already selects the right toolchain.
    env::remove_var("RUSTUP_TOOLCHAIN");

    let idl = IdlBuilder::new().program_path(program).build()?;
    let json = format!("{}\n", serde_json::to_string_pretty(&idl)?);

    if check {
        let committed = fs::read_to_string(&output).unwrap_or_default();
        if committed != json {
            eprintln!(
                "{} is stale. Regenerate it with: make -C program idl",
                output.display()
            );
            return Ok(ExitCode::FAILURE);
        }
        println!("IDL is up to date.");
    } else {
        fs::create_dir_all(output.parent().expect("output has a parent"))?;
        fs::write(&output, json)?;
        println!("Wrote {}", output.display());
    }
    Ok(ExitCode::SUCCESS)
}
