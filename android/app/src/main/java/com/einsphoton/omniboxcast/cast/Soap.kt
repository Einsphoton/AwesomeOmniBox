package com.einsphoton.omniboxcast.cast

import java.net.HttpURLConnection
import java.net.SocketTimeoutException
import java.net.URL

class SoapException(
    message: String,
    val action: String = "",
    val status: Int = 0,
    val fault: String = "",
) : Exception(message)

/** UPnP / SOAP 控制调用，所有 DLNA 电视投影仪都吃这套标准动作 */
object Soap {

    private const val UA = "OmniBoxCast/1.0 UPnP/1.1"

    fun buildEnvelope(serviceType: String, action: String, args: Map<String, Any?>): String {
        val inner = StringBuilder()
        for ((key, value) in args) {
            inner.append('<').append(key).append('>')
                .append(Xml.escape(value))
                .append("</").append(key).append('>')
        }
        return "<?xml version=\"1.0\" encoding=\"utf-8\"?>" +
            "<s:Envelope xmlns:s=\"http://schemas.xmlsoap.org/soap/envelope/\" " +
            "s:encodingStyle=\"http://schemas.xmlsoap.org/soap/encoding/\">" +
            "<s:Body><u:$action xmlns:u=\"$serviceType\">$inner</u:$action></s:Body>" +
            "</s:Envelope>"
    }

    fun invoke(
        controlUrl: String,
        serviceType: String,
        action: String,
        args: Map<String, Any?> = emptyMap(),
        timeoutMs: Int = 8_000,
        logger: Logger = NoopLogger,
    ): String {
        val body = buildEnvelope(serviceType, action, args)
        var connection: HttpURLConnection? = null
        try {
            connection = URL(controlUrl).openConnection() as HttpURLConnection
            connection.requestMethod = "POST"
            connection.connectTimeout = 4_000
            connection.readTimeout = timeoutMs
            connection.doOutput = true
            connection.useCaches = false
            connection.setRequestProperty("Content-Type", "text/xml; charset=\"utf-8\"")
            connection.setRequestProperty("SOAPAction", "\"$serviceType#$action\"")
            connection.setRequestProperty("User-Agent", UA)
            connection.setRequestProperty("Connection", "close")
            val payload = body.toByteArray(Charsets.UTF_8)
            connection.setFixedLengthStreamingMode(payload.size)
            connection.outputStream.use { it.write(payload) }

            val status = connection.responseCode
            val text = try {
                val stream = if (status in 200..299) connection.inputStream else connection.errorStream
                stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
            } catch (_: Exception) {
                ""
            }
            if (status !in 200..299) {
                val fault = Xml.tag(text, "faultstring").ifBlank { Xml.tag(text, "errorDescription") }
                logger.debug("SOAP 失败 action=$action status=$status fault=$fault url=$controlUrl")
                throw SoapException(fault.ifBlank { "设备返回 $status" }, action, status, fault)
            }
            return text
        } catch (e: SoapException) {
            throw e
        } catch (e: SocketTimeoutException) {
            throw SoapException("设备响应超时", action)
        } catch (e: Exception) {
            throw SoapException("设备连接失败: ${e.message}", action)
        } finally {
            connection?.disconnect()
        }
    }
}
