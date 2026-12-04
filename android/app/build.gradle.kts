import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val keystorePropsFile = rootProject.file("keystore.properties")
val keystoreProps = Properties().apply {
    if (keystorePropsFile.exists()) keystorePropsFile.inputStream().use { load(it) }
}
val hasReleaseKeystore =
    keystorePropsFile.exists() && !keystoreProps.getProperty("storeFile").isNullOrBlank()

android {
    namespace = "com.einsphoton.omniboxcast"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.einsphoton.omniboxcast"
        minSdk = 24
        targetSdk = 34
        versionCode = 1
        versionName = "1.0.0"
        // 只保留中英文资源，包体更小
        resourceConfigurations += listOf("zh", "en")
    }

    signingConfigs {
        // 不写 ~/.android：部分 CI / 沙箱环境没有写权限
        getByName("debug") {
            storeFile = rootProject.file("keystore/debug.jks")
            storePassword = "android"
            keyAlias = "androiddebugkey"
            keyPassword = "android"
        }
        if (hasReleaseKeystore) {
            create("release") {
                storeFile = rootProject.file(keystoreProps.getProperty("storeFile"))
                storePassword = keystoreProps.getProperty("storePassword")
                keyAlias = keystoreProps.getProperty("keyAlias")
                keyPassword = keystoreProps.getProperty("keyPassword")
                // v1 + v2：部分老电视的第三方安装器只认 JAR 签名
                enableV1Signing = true
                enableV2Signing = true
            }
        }
    }

    buildTypes {
        getByName("debug") {
            versionNameSuffix = "-debug"
        }
        getByName("release") {
            isMinifyEnabled = false
            isShrinkResources = false
            // 没有配置签名时退回 debug 签名，保证任何机器都能直接 assembleRelease 出可安装包
            signingConfig =
                if (hasReleaseKeystore) signingConfigs.getByName("release")
                else signingConfigs.getByName("debug")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_1_8
        targetCompatibility = JavaVersion.VERSION_1_8
    }

    kotlinOptions {
        jvmTarget = "1.8"
        freeCompilerArgs += listOf("-Xjvm-default=all")
    }

    buildFeatures {
        buildConfig = true
    }

    packaging {
        resources.excludes += setOf(
            "META-INF/AL2.0",
            "META-INF/LGPL2.1",
            "META-INF/*.kotlin_module",
        )
    }

    lint {
        abortOnError = false
        checkReleaseBuilds = false
    }

    testOptions {
        unitTests.isReturnDefaultValues = true
    }
}

/**
 * 投屏前端只有一份：web/cast.js + web/cast.css。
 * Docker 版直接挂载，Android 版在构建时复制进 assets，避免两套代码漂移。
 */
val webSourceDir = rootProject.file("../web")
val generatedWebAssets = layout.buildDirectory.dir("generated/webAssets")

val syncWebAssets by tasks.registering(Copy::class) {
    from(webSourceDir) {
        include("cast.js", "cast.css")
    }
    into(generatedWebAssets.map { it.dir("web") })
}

android.sourceSets.getByName("main").assets.srcDir(generatedWebAssets)

tasks.matching { it.name.startsWith("merge") && it.name.endsWith("Assets") }.configureEach {
    dependsOn(syncWebAssets)
}

dependencies {
    testImplementation("junit:junit:4.13.2")
    // 单元测试跑在 JVM 上，需要补一份 org.json（Android 运行时由系统提供）
    testImplementation("org.json:json:20240303")
}
