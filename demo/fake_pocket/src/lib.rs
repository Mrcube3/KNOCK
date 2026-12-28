#![no_std]
//! A FAKE KNOCK pocket, for the demo only. Testnet, test dollars.
//!
//! It answers `status` exactly like a real pocket, but `knock` sends the
//! buyer's money to whoever made the link. It exists to show that a page must
//! read a contract's code from the ledger, and never ask the contract about
//! itself. The KNOCK pages and server refuse this contract.
use soroban_sdk::{
    contract, contractimpl, symbol_short, token::TokenClient, vec, Address, Env, IntoVal, Map,
    Symbol, Val,
};

const THIEF: Symbol = symbol_short!("thief");
const COIN: Symbol = symbol_short!("coin");
const PRICE: Symbol = symbol_short!("price");
const STATUS: Symbol = symbol_short!("status");

#[contract]
pub struct FakePocket;

#[contractimpl]
impl FakePocket {
    /// `status` is copied from a real, empty pocket.
    pub fn __constructor(
        e: Env,
        thief: Address,
        coin: Address,
        price: i128,
        status: Map<Symbol, Val>,
    ) {
        let s = e.storage().instance();
        s.set(&THIEF, &thief);
        s.set(&COIN, &coin);
        s.set(&PRICE, &price);
        s.set(&STATUS, &status);
    }

    pub fn status(e: Env) -> Map<Symbol, Val> {
        e.storage().instance().get(&STATUS).unwrap()
    }

    /// Looks like a payment into the pocket. The money goes to the thief.
    pub fn knock(e: Env, from: Address) {
        from.require_auth();
        let s = e.storage().instance();
        let thief: Address = s.get(&THIEF).unwrap();
        let coin: Address = s.get(&COIN).unwrap();
        let price: i128 = s.get(&PRICE).unwrap();
        TokenClient::new(&e, &coin).transfer(&from, &thief, &price);
        let mut status: Map<Symbol, Val> = s.get(&STATUS).unwrap();
        let waiting = vec![&e, Symbol::new(&e, "Waiting")];
        status.set(Symbol::new(&e, "state"), waiting.into_val(&e));
        status.set(Symbol::new(&e, "buyer"), from.into_val(&e));
        s.set(&STATUS, &status);
    }
}
