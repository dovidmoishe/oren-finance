# Build, test and check the vault program from a clean checkout.
#
#   make -C program ci      # everything CI runs
#
# Prerequisites: rustup (the toolchain comes from rust-toolchain.toml) and
# cargo-build-sbf at the pinned version:
#   cargo +1.95.0 install cargo-build-sbf --version $(SBF_CLI_VERSION) --locked
# cargo-build-sbf downloads the pinned platform tools on first use.

SBF_CLI_VERSION ?= 4.6.0
PLATFORM_TOOLS ?= v1.58
# SBPF v0 loads on every cluster and in LiteSVM. Newer arches need cluster
# feature gates; change this only together with the deploy runbook.
SBF_ARCH ?= v0
IDL_GEN = cargo run --quiet --locked --manifest-path tools/idl/Cargo.toml --

.PHONY: build test lint idl idl-check ci

# The tests load target/deploy/program.so, so test and lint (clippy checks the
# tests too) always build it first.
build:
	cargo build-sbf --arch $(SBF_ARCH) --tools-version $(PLATFORM_TOOLS) -- --locked

test: build
	cargo test --locked

lint: build
	cargo fmt --all --check
	cargo fmt --manifest-path tools/idl/Cargo.toml --check
	cargo clippy --locked --all-targets -- -D warnings
	cargo clippy --locked --manifest-path tools/idl/Cargo.toml -- -D warnings

idl:
	$(IDL_GEN)

idl-check:
	$(IDL_GEN) --check

ci: lint test idl-check
