package com.einsphoton.omniboxcast.cast

import java.io.ByteArrayOutputStream
import java.net.URI
import java.net.URL
import java.security.SecureRandom
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

object Xml {
    fun escape(value: Any?): String = (value ?: "").toString()
        .replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace("\"", "&quot;")
        .replace("'", "&apos;")

    private val NUMERIC = Regex("&#(x?[0-9a-fA-F]+);")

    fun decode(value: String): String {
        var out = value
            .replace("&lt;", "<")
            .replace("&gt;", ">")
            .replace("&quot;", "\"")
            .replace("&apos;", "'")
        out = NUMERIC.replace(out) { m ->
            val raw = m.groupValues[1]
            val code = if (raw.startsWith("x", true)) raw.substring(1).toIntOrNull(16) else raw.toIntOrNull()
            if (code != null && code in 0..0x10FFFF) String(Character.toChars(code)) else m.value
        }
        return out.replace("&amp;", "&")
    }

    /** 取出 <Tag>value</Tag>，容忍命名空间前缀 */
    fun tag(text: String, name: String): String {
        val re = Regex(
            "<(?:[\\w-]+:)?${Regex.escape(name)}>([\\s\\S]*?)</(?:[\\w-]+:)?${Regex.escape(name)}>",
            RegexOption.IGNORE_CASE,
        )
        val m = re.find(text) ?: return ""
        return decode(m.groupValues[1].trim())
    }
}

object Urls {
    fun resolve(base: String, ref: String): String {
        if (ref.isBlank()) return ref
        return try {
            URI(base).resolve(ref).toString()
        } catch (_: Exception) {
            try {
                URL(URL(base), ref).toString()
            } catch (_: Exception) {
                ref
            }
        }
    }

    fun pathHint(url: String): String {
        return try {
            val path = URL(url).path ?: ""
            val base = path.split('/').filter { it.isNotEmpty() }.lastOrNull() ?: ""
            val sanitized = base.replace(Regex("[^\\w.\\-]"), "").take(80)
            sanitized.ifEmpty { "media" }
        } catch (_: Exception) {
            "media"
        }
    }

    private val MIME_BY_EXT = listOf(
        Regex("\\.m3u8?$", RegexOption.IGNORE_CASE) to "application/vnd.apple.mpegurl",
        Regex("\\.mp4$", RegexOption.IGNORE_CASE) to "video/mp4",
        Regex("\\.m4v$", RegexOption.IGNORE_CASE) to "video/mp4",
        Regex("\\.webm$", RegexOption.IGNORE_CASE) to "video/webm",
        Regex("\\.mkv$", RegexOption.IGNORE_CASE) to "video/x-matroska",
        Regex("\\.flv$", RegexOption.IGNORE_CASE) to "video/x-flv",
        Regex("\\.ts$", RegexOption.IGNORE_CASE) to "video/mp2t",
        Regex("\\.mov$", RegexOption.IGNORE_CASE) to "video/quicktime",
        Regex("\\.mp3$", RegexOption.IGNORE_CASE) to "audio/mpeg",
        Regex("\\.aac$", RegexOption.IGNORE_CASE) to "audio/aac",
    )

    private val EXT_BY_MIME = mapOf(
        "video/mp4" to ".mp4",
        "video/webm" to ".webm",
        "video/x-matroska" to ".mkv",
        "video/mp2t" to ".ts",
        "application/vnd.apple.mpegurl" to ".m3u8",
        "audio/mpeg" to ".mp3",
        "audio/aac" to ".aac",
    )

    fun guessMime(url: String): String {
        val path = try {
            URL(url).path ?: url
        } catch (_: Exception) {
            url
        }
        MIME_BY_EXT.firstOrNull { it.first.containsMatchIn(path) }?.let { return it.second }
        return "video/mp4"
    }

    /** 部分电视只认 URL 尾巴，没扩展名就补一个 */
    fun ensureExtension(name: String, mime: String): String {
        if (Regex("\\.[a-z0-9]{1,5}$", RegexOption.IGNORE_CASE).containsMatchIn(name)) return name
        return name + (EXT_BY_MIME[mime.lowercase()] ?: ".mp4")
    }

    fun isPlaylistUrl(url: String, contentType: String = ""): Boolean {
        val ct = contentType.lowercase()
        if (ct.contains("mpegurl") || ct.contains("m3u")) return true
        return try {
            val u = URL(url)
            Regex("\\.m3u8?(\\?|#|$)").containsMatchIn((u.path ?: "") + (u.query?.let { "?$it" } ?: ""))
        } catch (_: Exception) {
            Regex("\\.m3u8?(\\?|#|$)").containsMatchIn(url)
        }
    }

    fun isPlaylistBody(text: String): Boolean = text.trimStart().startsWith("#EXTM3U")

    fun firstMediaUri(playlist: String, baseUrl: String): String {
        for (raw in playlist.split('\n')) {
            val line = raw.trim()
            if (line.isEmpty() || line.startsWith("#")) continue
            return resolve(baseUrl, line)
        }
        return ""
    }

    fun isLoopbackUrl(url: String): Boolean {
        return try {
            val host = URL(url).host?.lowercase() ?: return false
            host == "localhost" || host == "127.0.0.1" || host == "::1" || host == "[::1]" ||
                host == "0.0.0.0" || host.endsWith(".localhost")
        } catch (_: Exception) {
            false
        }
    }

    fun isLoopbackHost(host: String): Boolean {
        val h = host.trim().removePrefix("[").removeSuffix("]").lowercase()
        return h == "localhost" || h == "127.0.0.1" || h == "::1" || h == "0.0.0.0" || h.endsWith(".localhost")
    }

    fun hostOf(url: String): String {
        return try {
            URL(url).host ?: ""
        } catch (_: Exception) {
            ""
        }
    }
}

object TimeUtil {
    private fun format(): SimpleDateFormat =
        SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US).apply {
            timeZone = TimeZone.getTimeZone("UTC")
        }

    fun isoNow(): String = format().format(Date())

    fun iso(epochMillis: Long): String = format().format(Date(epochMillis))

    fun parseTimeToSeconds(value: String): Double {
        if (value.isBlank()) return 0.0
        val parts = value.split(':').map { it.trim().toDoubleOrNull() ?: return 0.0 }
        return when (parts.size) {
            3 -> parts[0] * 3600 + parts[1] * 60 + parts[2]
            2 -> parts[0] * 60 + parts[1]
            1 -> parts[0]
            else -> 0.0
        }
    }

    fun secondsToTime(total: Double): String {
        val s = total.toLong().coerceAtLeast(0)
        val h = s / 3600
        val m = (s % 3600) / 60
        val sec = s % 60
        return String.format(Locale.US, "%02d:%02d:%02d", h, m, sec)
    }
}

private val HEX = "0123456789abcdef".toCharArray()

fun randomId(bytes: Int): String {
    val data = ByteArray(bytes)
    SecureRandom().nextBytes(data)
    val sb = StringBuilder(bytes * 2)
    for (b in data) {
        val v = b.toInt() and 0xFF
        sb.append(HEX[v ushr 4]).append(HEX[v and 0x0F])
    }
    return sb.toString()
}

fun hmacSha256Hex(secret: String, data: String, chars: Int = 32): String {
    val mac = Mac.getInstance("HmacSHA256")
    mac.init(SecretKeySpec(secret.toByteArray(Charsets.UTF_8), "HmacSHA256"))
    val bytes = mac.doFinal(data.toByteArray(Charsets.UTF_8))
    val sb = StringBuilder(bytes.size * 2)
    for (b in bytes) {
        val v = b.toInt() and 0xFF
        sb.append(HEX[v ushr 4]).append(HEX[v and 0x0F])
    }
    return sb.substring(0, minOf(chars, sb.length))
}

fun constantTimeEquals(a: String, b: String): Boolean {
    if (a.length != b.length) return false
    var diff = 0
    for (i in a.indices) diff = diff or (a[i].code xor b[i].code)
    return diff == 0
}

private const val B64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"
private val B64_INDEX = IntArray(128) { -1 }.also { table ->
    B64_ALPHABET.forEachIndexed { index, c -> table[c.code] = index }
}

/** URL-safe Base64（不补 padding）。手写是为了不依赖 API 26 才有的 java.util.Base64。 */
object B64 {
    fun encodeUtf8(input: String): String {
        val bytes = input.toByteArray(Charsets.UTF_8)
        val sb = StringBuilder((bytes.size + 2) / 3 * 4)
        var i = 0
        while (i < bytes.size) {
            val b0 = bytes[i].toInt() and 0xFF
            val b1 = if (i + 1 < bytes.size) bytes[i + 1].toInt() and 0xFF else 0
            val b2 = if (i + 2 < bytes.size) bytes[i + 2].toInt() and 0xFF else 0
            val n = (b0 shl 16) or (b1 shl 8) or b2
            sb.append(B64_ALPHABET[(n ushr 18) and 63])
            sb.append(B64_ALPHABET[(n ushr 12) and 63])
            if (i + 1 < bytes.size) sb.append(B64_ALPHABET[(n ushr 6) and 63])
            if (i + 2 < bytes.size) sb.append(B64_ALPHABET[n and 63])
            i += 3
        }
        return sb.toString()
    }

    fun decodeUtf8(input: String): String {
        val out = ByteArrayOutputStream()
        var buffer = 0
        var bits = 0
        for (c in input) {
            val v = if (c.code < 128) B64_INDEX[c.code] else -1
            if (v < 0) continue
            buffer = (buffer shl 6) or v
            bits += 6
            if (bits >= 8) {
                bits -= 8
                out.write((buffer ushr bits) and 0xFF)
            }
        }
        return out.toString("UTF-8")
    }
}

private val DROP_HEADERS = setOf(
    "host", "connection", "content-length", "upgrade", "keep-alive", "transfer-encoding",
)

/** 归一化 Header，过滤掉不该转发的字段 */
fun sanitizeForwardHeaders(input: Map<String, String>?): Map<String, String> {
    if (input.isNullOrEmpty()) return emptyMap()
    val out = LinkedHashMap<String, String>()
    for ((rawKey, rawValue) in input) {
        val key = rawKey.trim().lowercase()
        if (key.isEmpty() || key in DROP_HEADERS) continue
        val value = rawValue.replace(Regex("[\\r\\n]+"), " ").trim()
        if (value.isEmpty() || value.length > 2048) continue
        out[key] = value
    }
    return out
}
