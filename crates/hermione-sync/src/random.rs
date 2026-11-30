//! Randomness straight from the operating system.

use zeroize::Zeroizing;

/// Fills `buf` with random bytes from the OS. There is no fallback: if the OS
/// can't give randomness, nothing secret should be made.
pub(crate) fn fill(buf: &mut [u8]) {
    getrandom::fill(buf).expect("the operating system's random source failed");
}

/// 32 random bytes for a new secret key, wiped when dropped.
pub(crate) fn bytes32() -> Zeroizing<[u8; 32]> {
    let mut bytes = Zeroizing::new([0u8; 32]);
    fill(bytes.as_mut());
    bytes
}
