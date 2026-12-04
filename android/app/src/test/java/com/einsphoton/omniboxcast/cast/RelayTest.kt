package com.einsphoton.omniboxcast.cast

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

class RelayTest {

    private fun relay(): Relay = Relay(CastConfig(), TokenCodec("secret", 3600), NoopLogger)

    @Test
    fun rewritesSegmentsKeysAndAbsoluteUrls() {
        val playlist = """
            #EXTM3U
            #EXT-X-VERSION:3
            #EXT-X-KEY:METHOD=AES-128,URI="key.bin"
            #EXTINF:10,
            seg1.ts
            #EXTINF:10,
            http://cdn.example.com/abs/seg2.ts
        """.trimIndent()

        val out = relay().rewritePlaylist(
            playlist,
            "http://cdn.example.com/hls/master.m3u8",
            "http://192.168.1.5:7024",
            mapOf("referer" to "http://cdn.example.com/"),
        )

        val urls = Regex("http://192\\.168\\.1\\.5:7024/r/[^\\s\"]+").findAll(out).map { it.value }.toList()
        assertEquals(3, urls.size)
        assertTrue(out.contains("#EXT-X-VERSION:3"))
        assertTrue(out.contains("URI=\"http://192.168.1.5:7024/r/"))
        assertFalse(out.contains("\nseg1.ts"))

        val codec = TokenCodec("secret", 3600)
        val resolved = urls.map { url ->
            val token = url.removePrefix("http://192.168.1.5:7024/r/").substringBefore('/')
            codec.resolve(token)?.url
        }
        assertEquals(
            listOf(
                "http://cdn.example.com/hls/key.bin",
                "http://cdn.example.com/hls/seg1.ts",
                "http://cdn.example.com/abs/seg2.ts",
            ),
            resolved,
        )
    }

    @Test
    fun keepsCommentsAndBlankLines() {
        val out = relay().rewritePlaylist(
            "#EXTM3U\n\n#EXT-X-ENDLIST\n",
            "http://x/y.m3u8",
            "http://192.168.1.5:7024",
            emptyMap(),
        )
        assertTrue(out.startsWith("#EXTM3U"))
        assertTrue(out.contains("#EXT-X-ENDLIST"))
    }

    @Test
    fun upstreamHeadersCarryReferer() {
        val headers = relay().buildUpstreamHeaders("http://origin.example/a.mp4", emptyMap())
        assertEquals("http://origin.example/", headers["referer"])
        assertEquals("identity", headers["accept-encoding"])
        assertNotNull(headers["user-agent"])
    }
}
