package com.kqps.backend

import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

/**
 * Verifies the decoded cookie value emitted by express-session + cookie-signature 1.0.7.
 *
 * The HTTP adapter must first parse the Cookie header using RFC-compatible cookie parsing
 * and percent-decode the cookie value (without converting '+' to a space). This function
 * accepts that decoded value, including the leading "s:" marker.
 *
 * It only verifies signatures; it never creates session cookies or changes session IDs.
 */
object ExpressSessionCookie {
    private const val PREFIX = "s:"
    private const val HMAC_ALGORITHM = "HmacSHA256"

    fun verifyDecodedCookieValue(value: String?, secret: String): String? {
        if (value == null || !value.startsWith(PREFIX) || secret.length < 64) return null

        val signedPayload = value.substring(PREFIX.length)
        val separator = signedPayload.lastIndexOf('.')
        if (separator <= 0 || separator == signedPayload.lastIndex) return null

        val sessionId = signedPayload.substring(0, separator)
        if (sessionId.any { it.isWhitespace() || it == ';' || it == ',' }) return null

        val expectedSignature = signPayload(sessionId, secret) ?: return null
        val supplied = signedPayload.toByteArray(StandardCharsets.UTF_8)
        val expected = "$sessionId.$expectedSignature".toByteArray(StandardCharsets.UTF_8)

        return if (MessageDigest.isEqual(expected, supplied)) sessionId else null
    }

    private fun signPayload(sessionId: String, secret: String): String? = try {
        val mac = Mac.getInstance(HMAC_ALGORITHM)
        mac.init(SecretKeySpec(secret.toByteArray(StandardCharsets.UTF_8), HMAC_ALGORITHM))
        java.util.Base64.getEncoder().withoutPadding()
            .encodeToString(mac.doFinal(sessionId.toByteArray(StandardCharsets.UTF_8)))
    } catch (_: Exception) {
        null
    }
}
