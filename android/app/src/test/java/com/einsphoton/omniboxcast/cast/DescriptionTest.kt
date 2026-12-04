package com.einsphoton.omniboxcast.cast

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

class DescriptionTest {

    private val location = "http://192.168.1.20:49152/description.xml"

    @Test
    fun parsesNestedDeviceAndResolvesRelativeControlUrls() {
        val xml = """
            <?xml version="1.0"?>
            <root xmlns="urn:schemas-upnp-org:device-1-0">
              <device>
                <deviceType>urn:schemas-upnp-org:device:MediaRenderer:1</deviceType>
                <friendlyName>客厅电视 &amp; 投影</friendlyName>
                <manufacturer>Xiaomi</manufacturer>
                <modelName>MiTV 4A</modelName>
                <UDN>uuid:living-room</UDN>
                <serviceList>
                  <service>
                    <serviceType>urn:schemas-upnp-org:service:AVTransport:1</serviceType>
                    <controlURL>control/av</controlURL>
                  </service>
                  <service>
                    <serviceType>urn:schemas-upnp-org:service:RenderingControl:1</serviceType>
                    <controlURL>/control/rc</controlURL>
                  </service>
                  <service>
                    <serviceType>urn:schemas-upnp-org:service:ConnectionManager:1</serviceType>
                    <controlURL>http://192.168.1.20:49152/control/cm</controlURL>
                  </service>
                </serviceList>
                <deviceList>
                  <device>
                    <deviceType>urn:schemas-upnp-org:device:MediaRenderer:1</deviceType>
                    <friendlyName>卧室电视</friendlyName>
                    <UDN>uuid:bedroom</UDN>
                    <serviceList>
                      <service>
                        <serviceType>urn:schemas-upnp-org:service:AVTransport:1</serviceType>
                        <controlURL>/control/av2</controlURL>
                      </service>
                    </serviceList>
                  </device>
                </deviceList>
              </device>
            </root>
        """.trimIndent()

        val devices = DeviceDescription.parse(xml, location)
        assertEquals(2, devices.size)

        val living = devices.first { it.name == "客厅电视 & 投影" }
        assertEquals("uuid:living-room", living.id)
        assertEquals("Xiaomi", living.manufacturer)
        assertEquals("http://192.168.1.20:49152/control/av", living.avTransport?.controlUrl)
        assertEquals("http://192.168.1.20:49152/control/rc", living.renderingControl?.controlUrl)
        assertEquals("http://192.168.1.20:49152/control/cm", living.connectionManager?.controlUrl)
        assertNotNull(living.avTransport)

        val bedroom = devices.first { it.name == "卧室电视" }
        assertEquals("http://192.168.1.20:49152/control/av2", bedroom.avTransport?.controlUrl)
        assertNull(bedroom.renderingControl)
    }

    @Test
    fun ignoresNonRendererDevices() {
        val xml = """
            <root><device>
              <deviceType>urn:schemas-upnp-org:device:Basic:1</deviceType>
              <friendlyName>Router</friendlyName>
              <UDN>uuid:router</UDN>
            </device></root>
        """.trimIndent()
        assertEquals(0, DeviceDescription.parse(xml, location).size)
    }

    @Test
    fun parsesSinkProtocolInfoAndHlsSupport() {
        val info = DlnaClient.parseSinkProtocolInfo(
            "http-get:*:video/mp4:*, http-get:*:application/vnd.apple.mpegurl:*,http-get:*:video/mpeg:*",
        )
        assertEquals(3, info.size)
        assertEquals(true, DlnaClient.mimesSupportHls(info))
        assertEquals(false, DlnaClient.mimesSupportHls(setOf("video/mp4")))
        assertEquals(true, DlnaClient.mimesSupportHls(setOf("*/*")))
        assertNull(DlnaClient.mimesSupportHls(null))
    }

    @Test
    fun buildsDidlMetadataWithEscapedValues() {
        val didl = DlnaClient.buildDidlMetadata("A & B", "http://x/a?b=1&c=2", "video/mp4")
        assertEquals(true, didl.contains("A &amp; B"))
        assertEquals(true, didl.contains("http://x/a?b=1&amp;c=2"))
        assertEquals(true, didl.contains("DLNA.ORG_OP=01"))
    }
}
