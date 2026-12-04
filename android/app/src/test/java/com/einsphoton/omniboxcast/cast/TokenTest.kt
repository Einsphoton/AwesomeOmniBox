package com.einsphoton.omniboxcast.cast

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class TokenTest {

    @Test
    fun roundTripsUrlAndHeaders() {
        val codec = TokenCodec("secret", 3600)
        val token = codec.create("http://origin/a.m3u8?x=1", mapOf("Referer" to "http://origin/", "X-Ignored" to "yes"))
        val payload = codec.resolve(token)
        assertEquals("http://origin/a.m3u8?x=1", payload?.url)
        assertEquals("http://origin/", payload?.headers?.get("referer"))
        assertEquals("yes", payload?.headers?.get("x-ignored"))
    }

    @Test
    fun rejectsTamperedToken() {
        val codec = TokenCodec("secret", 3600)
        val token = codec.create("http://origin/a.mp4", emptyMap())
        val tampered = token.dropLast(1) + if (token.last() == 'a') 'b' else 'a'
        assertNull(codec.resolve(tampered))
        assertNull(TokenCodec("other-secret", 3600).resolve(token))
    }

    @Test
    fun rejectsExpiredToken() {
        val codec = TokenCodec("secret", -10)
        val token = codec.create("http://origin/a.mp4", emptyMap())
        assertNull(codec.resolve(token))
    }

    @Test
    fun relayUrlsAreSignedAndResolvable() {
        val codec = TokenCodec("secret", 3600)
        val relay = Relay(CastConfig(), codec, NoopLogger)
        val url = relay.targetUrlFor("http://192.168.1.5:7024", "http://origin/stream/abc", emptyMap(), "video/mp4")
        assertTrue(url.startsWith("http://192.168.1.5:7024/r/"))
        assertTrue(url.endsWith(".mp4"))
        val token = url.removePrefix("http://192.168.1.5:7024/r/").substringBefore('/')
        assertEquals("http://origin/stream/abc", codec.resolve(token)?.url)
    }

    @Test
    fun base64HandlesUnicodeAndPaddingBoundaries() {
        for (text in listOf("", "a", "ab", "abc", "abcd", "中文投屏", "http://x/y?z=1&k=中文")) {
            assertEquals(text, B64.decodeUtf8(B64.encodeUtf8(text)))
        }
    }
}
