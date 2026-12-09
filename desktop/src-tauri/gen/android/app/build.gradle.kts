import java.util.Properties
import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("rust")
}

val tauriProperties = Properties().apply {
    val propFile = file("tauri.properties")
    if (propFile.exists()) {
        propFile.inputStream().use { load(it) }
    }
}

abstract class GenerateVectorDebugNetworkSecurity : DefaultTask() {
    @get:Input
    abstract val cleartextHosts: Property<String>

    @get:OutputDirectory
    abstract val resourcesDirectory: DirectoryProperty

    @TaskAction
    fun generate() {
        val hosts = cleartextHosts.get().split(',').filter(String::isNotEmpty)
        require(hosts.all { it.matches(Regex("[0-9.]+")) })
        val rules = if (hosts.isEmpty()) "" else hosts.joinToString(
            prefix = "<domain-config cleartextTrafficPermitted=\"true\">",
            postfix = "</domain-config>",
            separator = ""
        ) { "<domain includeSubdomains=\"false\">$it</domain>" }
        val config = resourcesDirectory.file("xml/vector_debug_network_security.xml").get().asFile
        config.parentFile.mkdirs()
        config.writeText("<network-security-config><base-config cleartextTrafficPermitted=\"false\"/>$rules</network-security-config>")
    }
}

val debugNetworkSecurity = tasks.register<GenerateVectorDebugNetworkSecurity>("generateVectorDebugNetworkSecurity") {
    cleartextHosts.set(providers.environmentVariable("VECTOR_ANDROID_CLEAR_HOSTS").orElse(""))
    resourcesDirectory.set(layout.buildDirectory.dir("generated/vectorDebug/res"))
}

android {
    compileSdk = 36
    namespace = "io.github.nep1er.vector"
    defaultConfig {
        applicationId = "io.github.nep1er.vector"
        minSdk = 24
        targetSdk = 36
        versionCode = tauriProperties.getProperty("tauri.android.versionCode", "1").toInt()
        versionName = tauriProperties.getProperty("tauri.android.versionName", "1.0")
    }
    buildTypes {
        getByName("debug") {
            isDebuggable = true
            isJniDebuggable = true
            isMinifyEnabled = false
            packaging {
                jniLibs.keepDebugSymbols.add("*/arm64-v8a/*.so")
                jniLibs.keepDebugSymbols.add("*/armeabi-v7a/*.so")
                jniLibs.keepDebugSymbols.add("*/x86/*.so")
                jniLibs.keepDebugSymbols.add("*/x86_64/*.so")
            }
        }
        getByName("release") {
            optimization {
               enable = true
            }
            proguardFiles(
                *fileTree(".") {
                  include("**/*.pro")
                  exclude("build/**")
                }.files.toTypedArray()
            )
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_1_8
        targetCompatibility = JavaVersion.VERSION_1_8
    }
    buildFeatures {
        buildConfig = true
    }
}

androidComponents {
    onVariants(selector().withBuildType("debug")) { variant ->
        variant.sources.res?.addGeneratedSourceDirectory(
            debugNetworkSecurity, GenerateVectorDebugNetworkSecurity::resourcesDirectory
        )
    }
}

kotlin {
    compilerOptions {
        jvmTarget = JvmTarget.JVM_1_8
    }
}

rust {
    rootDirRel = "../../../"
}

dependencies {
    implementation("androidx.webkit:webkit:1.14.0")
    implementation("androidx.appcompat:appcompat:1.7.1")
    implementation("androidx.activity:activity-ktx:1.10.1")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.lifecycle:lifecycle-process:2.10.0")
    testImplementation("junit:junit:4.13.2")
    androidTestImplementation("androidx.test.ext:junit:1.1.4")
    androidTestImplementation("androidx.test.espresso:espresso-core:3.5.0")
}

apply(from = file("tauri.build.gradle.kts"))
