package com.einsphoton.omniboxcast.cast

import org.json.JSONObject

/**
 * 中转链接的签名：payload 里带源地址、请求头、过期时间，HMAC 签名后不用落库。
 * 链接形如 /r/<base64url>.<hmac>/<hint>
 */
class TokenCodec(private val secret: String, private val ttlSeconds: Long) {

    data class Payload(val url: String, val headers: Map<String, String>)

    fun create(url: String, headers: Map<String, String>): String {
        val payload = JSONObject()
        payload.put("u", url)
        val headerJson = JSONObject()
        for ((key, value) in sanitizeForwardHeaders(headers)) headerJson.put(key, value)
        payload.put("h", headerJson)
        payload.put("e", System.currentTimeMillis() / 1000 + ttlSeconds)
        val body = B64.encodeUtf8(payload.toString())
        return "$body.${hmacSha256Hex(secret, body)}"
    }

    fun resolve(token: String): Payload? {
        if (!token.contains('.')) return null
        val index = token.lastIndexOf('.')
        if (index <= 0 || index >= token.length - 1) return null
        val body = token.substring(0, index)
        val signature = token.substring(index + 1)
        if (!constantTimeEquals(signature, hmacSha256Hex(secret, body))) return null
        return try {
            val payload = JSONObject(B64.decodeUtf8(body))
            val url = payload.optString("u", "")
            if (url.isEmpty()) return null
            val expiry = payload.optLong("e", 0L)
            if (expiry > 0 && expiry < System.currentTimeMillis() / 1000) return null
            val headers = LinkedHashMap<String, String>()
            val headerJson = payload.optJSONObject("h")
            if (headerJson != null) {
                for (key in headerJson.keys()) headers[key] = headerJson.optString(key, "")
            }
            Payload(url, sanitizeForwardHeaders(headers))
        } catch (_: Exception) {
            null
        }
    }
}
