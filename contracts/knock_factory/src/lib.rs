#![no_std]
//! KNOCK factory: deploys one pocket contract per deal.
//!
//! - The pocket address is derived from this factory's address and a salt
//!   that itself hashes the owner with a caller-chosen salt. Only the owner
//!   can authorize `create`, so nobody else can take the address first.
//!   `address_for` predicts the address before deployment.
//! - Every pocket is deployed from the fixed WASM hash given to this factory's
//!   constructor. There is no upgrade function.
//! - Each owner's pockets are listed with pages.
use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, xdr::ToXdr, Address, BytesN,
    ContractExecutable, Env, Symbol, Vec,
};

/// ~30 days at 5 seconds per ledger: extend when an entry has less than this.
pub const TTL_THRESHOLD: u32 = 518_400;
/// ~90 days at 5 seconds per ledger: the TTL new and touched entries get.
pub const TTL_EXTEND: u32 = 1_555_200;
/// Largest page `pockets` will return.
pub const MAX_PAGE_SIZE: u32 = 50;
/// Page size used when the caller passes 0.
pub const DEFAULT_PAGE_SIZE: u32 = 20;

#[contracterror]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum FactoryError {
    ZeroPrice = 1,
    LastDayPassed = 2,
    AlreadyCreated = 3,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Page {
    pub items: Vec<Address>,
    pub total: u32,
    pub page: u32,
    pub page_size: u32,
}

#[contracttype]
enum Key {
    WasmHash,
    List,
    Pockets(Address),
    Used(BytesN<32>),
}

#[contract]
pub struct KnockFactory;

#[contractimpl]
impl KnockFactory {
    /// The pocket code hash and the stolen-money list, fixed forever.
    pub fn __constructor(e: Env, wasm_hash: BytesN<32>, list: Address) {
        let s = e.storage().instance();
        s.set(&Key::WasmHash, &wasm_hash);
        s.set(&Key::List, &list);
        s.extend_ttl(TTL_THRESHOLD, TTL_EXTEND);
    }

    fn salt_for(e: &Env, owner: &Address, salt: &BytesN<32>) -> BytesN<32> {
        let xdr = (Symbol::new(e, "knock_pocket"), owner.clone(), salt.clone()).to_xdr(e);
        e.crypto().sha256(&xdr).to_bytes()
    }

    /// The pocket address for (owner, salt), before or after it is deployed.
    pub fn address_for(e: Env, owner: Address, salt: BytesN<32>) -> Address {
        let derived = Self::salt_for(&e, &owner, &salt);
        e.deployer()
            .with_current_contract(derived)
            .deployed_address()
    }

    /// Deploy one pocket for `owner`. The owner must authorize this call.
    pub fn create(
        e: Env,
        owner: Address,
        deal: BytesN<32>,
        coin: Address,
        price: i128,
        last_day: u64,
        salt: BytesN<32>,
    ) -> Result<Address, FactoryError> {
        owner.require_auth();
        if price <= 0 {
            return Err(FactoryError::ZeroPrice);
        }
        if last_day <= e.ledger().timestamp() {
            return Err(FactoryError::LastDayPassed);
        }
        let derived = Self::salt_for(&e, &owner, &salt);
        let used_key = Key::Used(derived.clone());
        if e.storage().persistent().has(&used_key) {
            return Err(FactoryError::AlreadyCreated);
        }
        let wasm_hash: BytesN<32> = e.storage().instance().get(&Key::WasmHash).unwrap();
        let list: Address = e.storage().instance().get(&Key::List).unwrap();

        // Reserve the salt before deploying, so the same salt cannot be used twice.
        e.storage().persistent().set(&used_key, &true);
        e.storage()
            .persistent()
            .extend_ttl(&used_key, TTL_THRESHOLD, TTL_EXTEND);

        let addr = e.deployer().with_current_contract(derived).deploy_contract(
            ContractExecutable::Wasm(wasm_hash),
            (owner.clone(), coin, price, deal, last_day, list),
        );

        // Add to the owner's list.
        let pkey = Key::Pockets(owner);
        let mut all: Vec<Address> = e
            .storage()
            .persistent()
            .get(&pkey)
            .unwrap_or_else(|| Vec::new(&e));
        all.push_back(addr.clone());
        e.storage().persistent().set(&pkey, &all);
        e.storage()
            .persistent()
            .extend_ttl(&pkey, TTL_THRESHOLD, TTL_EXTEND);
        e.storage().instance().extend_ttl(TTL_THRESHOLD, TTL_EXTEND);
        Ok(addr)
    }

    /// One page of an owner's pockets, oldest first. `page` starts at 0.
    pub fn pockets(e: Env, owner: Address, page: u32, page_size: u32) -> Page {
        let all: Vec<Address> = e
            .storage()
            .persistent()
            .get(&Key::Pockets(owner))
            .unwrap_or_else(|| Vec::new(&e));
        let total = all.len();
        let size = if page_size == 0 {
            DEFAULT_PAGE_SIZE
        } else if page_size > MAX_PAGE_SIZE {
            MAX_PAGE_SIZE
        } else {
            page_size
        };
        let mut items = Vec::new(&e);
        let start = page as u64 * size as u64;
        if start < total as u64 {
            let end = (start + size as u64).min(total as u64) as u32;
            for i in (start as u32)..end {
                if let Some(a) = all.get(i) {
                    items.push_back(a);
                }
            }
        }
        Page {
            items,
            total,
            page,
            page_size: size,
        }
    }

    pub fn pocket_count(e: Env, owner: Address) -> u32 {
        e.storage()
            .persistent()
            .get::<_, Vec<Address>>(&Key::Pockets(owner))
            .map(|v| v.len())
            .unwrap_or(0)
    }

    pub fn wasm_hash(e: Env) -> BytesN<32> {
        e.storage().instance().get(&Key::WasmHash).unwrap()
    }

    pub fn list(e: Env) -> Address {
        e.storage().instance().get(&Key::List).unwrap()
    }
}

#[cfg(test)]
mod test;
