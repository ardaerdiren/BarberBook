export async function hashPassword() {
  return "test-dummy-hash";
}

export async function verifyPassword(password, storedHash) {
  return password === "correct-test-password" && storedHash === "test-password-hash";
}
