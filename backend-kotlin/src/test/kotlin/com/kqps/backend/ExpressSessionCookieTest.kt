package com.kqps.backend

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class ExpressSessionCookieTest {
    // Synthetic fixture only; this secret is not used by any deployment.
    private val secret = "synthetic-test-secret-that-is-never-used-in-production-0123456789"
    private val validCookie =
        "s:synthetic-session-id_1234567890.dQUPI/JvoZTH1+tPMfNQTf6M8vQU2uAAZvh/98Oq2Kg"

    @Test
    fun verifiesExpressCookieSignature() {
        assertEquals(
            "synthetic-session-id_1234567890",
            ExpressSessionCookie.verifyDecodedCookieValue(validCookie, secret)
        )
    }

    @Test
    fun rejectsTamperedSessionIdAndSignature() {
        assertNull(ExpressSessionCookie.verifyDecodedCookieValue(validCookie.replace("session-id", "session-ix"), secret))
        assertNull(ExpressSessionCookie.verifyDecodedCookieValue(validCookie.dropLast(1) + "A", secret))
    }

    @Test
    fun rejectsMalformedUnsignedOrWeakSecretValues() {
        assertNull(ExpressSessionCookie.verifyDecodedCookieValue(null, secret))
        assertNull(ExpressSessionCookie.verifyDecodedCookieValue("session-id.signature", secret))
        assertNull(ExpressSessionCookie.verifyDecodedCookieValue("s:missing-separator", secret))
        assertNull(ExpressSessionCookie.verifyDecodedCookieValue("s:.signature", secret))
        assertNull(ExpressSessionCookie.verifyDecodedCookieValue(validCookie, "short"))
    }
}
