package com.aurora.hub.data

import com.google.gson.annotations.SerializedName
import retrofit2.Retrofit
import retrofit2.converter.gson.GsonConverterFactory
import retrofit2.http.GET
import retrofit2.http.Headers
import java.util.concurrent.TimeUnit

private const val GITHUB_REPO = "Einsphoton/AwesomeOmniBox"
private const val APK_NAME = "aurora-android-debug.apk"
private val versionPattern = Regex("""[0-9]+\.[0-9]+\.[0-9]+""")

data class AppUpdate(val version: String, val downloadUrl: String)

internal data class GitHubRelease(
    @SerializedName("tag_name") val tag: String?,
    val assets: List<GitHubAsset>?,
)

internal data class GitHubAsset(val name: String?, val state: String?)

private interface GitHubReleaseApi {
    @Headers("Accept: application/vnd.github+json")
    @GET("repos/$GITHUB_REPO/releases/latest")
    suspend fun latest(): GitHubRelease
}

object AppUpdateClient {
    const val releasesUrl = "https://github.com/$GITHUB_REPO/releases/latest"

    private val api by lazy {
        Retrofit.Builder()
            .baseUrl("https://api.github.com/")
            .client(HubClient.okHttp.newBuilder().callTimeout(10, TimeUnit.SECONDS).build())
            .addConverterFactory(GsonConverterFactory.create(HubClient.gson))
            .build()
            .create(GitHubReleaseApi::class.java)
    }

    suspend fun check(installedVersion: String): AppUpdate? =
        updateFromRelease(installedVersion, api.latest())
}

private fun versionParts(version: String): List<Int> {
    require(versionPattern.matches(version))
    return version.split('.').map { it.toInt() }
}

internal fun updateFromRelease(installedVersion: String, release: GitHubRelease): AppUpdate? {
    val tag = requireNotNull(release.tag)
    val version = tag.removePrefix("v")
    val candidate = versionParts(version)
    val installed = versionParts(installedVersion)
    val firstDifference = candidate.indices.firstOrNull { candidate[it] != installed[it] }
    if (firstDifference == null || candidate[firstDifference] < installed[firstDifference]) return null

    check(release.assets.orEmpty().any { it.name == APK_NAME && it.state == "uploaded" })
    return AppUpdate(version, "https://github.com/$GITHUB_REPO/releases/download/$tag/$APK_NAME")
}
