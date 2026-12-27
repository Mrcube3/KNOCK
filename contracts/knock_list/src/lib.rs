#![no_std]
//! KNOCK stolen-money list.
//!
//! This is a TEST list holding made-up entries only. Never add real people or
//! real wallet addresses that belong to others.
//!
//! Rules:
//! - Three keepers. Two distinct keepers must authorize adding, renewing or
//!   removing a warning.
//! - A warning has a reason code, a start date and an end date. It stops by
//!   itself after the end date unless two keepers renew it.
//! - Any single keeper can confirm the list is fresh ("heartbeat").
//! - Keepers cannot move money, open pockets or change notes. This contract
//!   has no functions that touch money.
use soroban_sdk::{contract, contracterror, contractimpl, contracttype, Address, Env, Vec};

/// ~30 days at 5 seconds per ledger: extend when an entry has less than this.
pub const TTL_THRESHOLD: u32 = 518_400;
/// ~90 days at 5 seconds per ledger: the TTL new and touched entries get.
pub const TTL_EXTEND: u32 = 1_555_200;

#[contracterror]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum ListError {
    NotKeeper = 1,
    SameKeeper = 2,
    ReasonRequired = 3,
    EndNotInFuture = 4,
    NoActiveWarning = 5,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Warning {
    pub reason: u32,
    pub since: u64,
    pub ends: u64,
}

/// What `look` returns. The pocket reads `flagged`, `version` and `confirmed`.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Look {
    pub flagged: bool,
    pub version: u32,
    pub confirmed: u64,
    pub reason: u32,
    pub since: u64,
    pub ends: u64,
}

#[contracttype]
enum Key {
    K1,
    K2,
    K3,
    Version,
    Confirmed,
    Warning(Address),
}

fn is_keeper_of(e: &Env, who: &Address) -> bool {
    let s = e.storage().instance();
    let k1: Address = s.get(&Key::K1).unwrap();
    let k2: Address = s.get(&Key::K2).unwrap();
    let k3: Address = s.get(&Key::K3).unwrap();
    who == &k1 || who == &k2 || who == &k3
}

#[contract]
pub struct KnockList;

#[contractimpl]
impl KnockList {
    /// Three keepers, all different. Version starts at 1. The list starts fresh.
    pub fn __constructor(e: Env, k1: Address, k2: Address, k3: Address) {
        assert!(
            k1 != k2 && k2 != k3 && k1 != k3,
            "keepers must be different"
        );
        let s = e.storage().instance();
        s.set(&Key::K1, &k1);
        s.set(&Key::K2, &k2);
        s.set(&Key::K3, &k3);
        s.set(&Key::Version, &1u32);
        s.set(&Key::Confirmed, &e.ledger().timestamp());
        s.extend_ttl(TTL_THRESHOLD, TTL_EXTEND);
    }

    fn bump_instance(e: &Env) {
        e.storage().instance().extend_ttl(TTL_THRESHOLD, TTL_EXTEND);
    }

    fn vote(e: &Env, v: u32) {
        e.storage().instance().set(&Key::Version, &(v + 1));
        e.storage()
            .instance()
            .set(&Key::Confirmed, &e.ledger().timestamp());
        Self::bump_instance(e);
    }

    fn check_keeper(e: &Env, who: &Address) -> Result<(), ListError> {
        if !is_keeper_of(e, who) {
            return Err(ListError::NotKeeper);
        }
        who.require_auth();
        Ok(())
    }

    fn two_keepers(e: &Env, a: &Address, b: &Address) -> Result<(), ListError> {
        if a == b {
            return Err(ListError::SameKeeper);
        }
        Self::check_keeper(e, a)?;
        Self::check_keeper(e, b)?;
        Ok(())
    }

    /// Any one keeper can confirm the list is fresh.
    pub fn confirm(e: Env, keeper: Address) -> Result<(), ListError> {
        Self::check_keeper(&e, &keeper)?;
        e.storage()
            .instance()
            .set(&Key::Confirmed, &e.ledger().timestamp());
        Self::bump_instance(&e);
        Ok(())
    }

    /// Two keepers add or renew a warning. `ends` must be in the future.
    pub fn flag(
        e: Env,
        k1: Address,
        k2: Address,
        who: Address,
        reason: u32,
        ends: u64,
    ) -> Result<(), ListError> {
        Self::two_keepers(&e, &k1, &k2)?;
        if reason == 0 {
            return Err(ListError::ReasonRequired);
        }
        let now = e.ledger().timestamp();
        if ends <= now {
            return Err(ListError::EndNotInFuture);
        }
        let key = Key::Warning(who);
        e.storage().persistent().set(
            &key,
            &Warning {
                reason,
                since: now,
                ends,
            },
        );
        e.storage()
            .persistent()
            .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND);
        let v: u32 = e.storage().instance().get(&Key::Version).unwrap_or(0);
        Self::vote(&e, v);
        Ok(())
    }

    /// Two keepers remove a warning that is still active. An expired warning
    /// needs no removal: `look` already reports it as not flagged.
    pub fn unflag(e: Env, k1: Address, k2: Address, who: Address) -> Result<(), ListError> {
        Self::two_keepers(&e, &k1, &k2)?;
        let now = e.ledger().timestamp();
        let key = Key::Warning(who);
        match e.storage().persistent().get::<_, Warning>(&key) {
            Some(w) if now <= w.ends => {}
            _ => return Err(ListError::NoActiveWarning),
        }
        e.storage().persistent().remove(&key);
        let v: u32 = e.storage().instance().get(&Key::Version).unwrap_or(0);
        Self::vote(&e, v);
        Ok(())
    }

    /// Flagged or not, list version, last time a keeper confirmed the list,
    /// and the warning details (all zero when there is no warning record).
    pub fn look(e: Env, who: Address) -> Look {
        let now = e.ledger().timestamp();
        let version: u32 = e.storage().instance().get(&Key::Version).unwrap_or(0);
        let confirmed: u64 = e.storage().instance().get(&Key::Confirmed).unwrap_or(0);
        match e
            .storage()
            .persistent()
            .get::<_, Warning>(&Key::Warning(who))
        {
            Some(w) => Look {
                flagged: now <= w.ends,
                version,
                confirmed,
                reason: w.reason,
                since: w.since,
                ends: w.ends,
            },
            None => Look {
                flagged: false,
                version,
                confirmed,
                reason: 0,
                since: 0,
                ends: 0,
            },
        }
    }

    pub fn is_keeper(e: Env, who: Address) -> bool {
        is_keeper_of(&e, &who)
    }

    pub fn keepers(e: Env) -> Vec<Address> {
        let s = e.storage().instance();
        let mut out = Vec::new(&e);
        out.push_back(s.get::<_, Address>(&Key::K1).unwrap());
        out.push_back(s.get::<_, Address>(&Key::K2).unwrap());
        out.push_back(s.get::<_, Address>(&Key::K3).unwrap());
        out
    }

    pub fn version(e: Env) -> u32 {
        e.storage().instance().get(&Key::Version).unwrap_or(0)
    }

    pub fn confirmed_at(e: Env) -> u64 {
        e.storage().instance().get(&Key::Confirmed).unwrap_or(0)
    }
}

#[cfg(test)]
mod test;
