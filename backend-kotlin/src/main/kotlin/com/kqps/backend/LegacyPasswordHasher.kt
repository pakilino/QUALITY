package com.kqps.backend

import org.bouncycastle.crypto.generators.SCrypt
import java.nio.charset.StandardCharsets
import java.security.MessageDigest

/**
 * Verifies the existing Node.js crypto.scryptSync(password, salt, 64) format.
 * This deliberately does not introduce a new password format or write hashes.
 */
object LegacyPasswordHasher {
    const val MAX_PASSWORD_LENGTH = 128
    private const val KEY_LENGTH = 64
    private const val SCRYPT_N = 16_384
    private const val SCRYPT_R = 8
    private const val SCRYPT_P = 1

    fun verify(password: String, salt: String, expectedHex: String): Boolean {
        if (password.length > MAX_PASSWORD_LENGTH || salt.isEmpty()) return false
        if (expectedHex.length != KEY_LENGTH * 2 || !expectedHex.matches(Regex("[0-9a-fA-F]+"))) return false

        val expected = decodeHex(expectedHex) ?: return false
        val actual = SCrypt.generate(
            password.toByteArray(StandardCharsets.UTF_8),
            salt.toByteArray(StandardCharsets.UTF_8),
            SCRYPT_N,
            SCRYPT_R,
            SCRYPT_P,
            KEY_LENGTH
        )
        return MessageDigest.isEqual(actual, expected)
    }

    private fun decodeHex(value: String): ByteArray? = try {
        ByteArray(value.length / 2) { index ->
            value.substring(index * 2, index * 2 + 2).toInt(16).toByte()
        }
    } catch (_: IllegalArgumentException) {
        null
    }
}
