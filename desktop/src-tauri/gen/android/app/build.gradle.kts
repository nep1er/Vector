import java.util.Properties
import java.util.Locale
import javax.xml.parsers.DocumentBuilderFactory
import org.jetbrains.kotlin.gradle.dsl.JvmTarget
import org.w3c.dom.Element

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
val compactCoverageApk = providers.gradleProperty("vectorCompactCoverageApk").map(String::toBoolean).getOrElse(false)

abstract class VerifyVectorKotlinCoverage : DefaultTask() {
    @get:InputFile
    abstract val report: RegularFileProperty

    @get:InputFiles
    abstract val kotlinSources: ConfigurableFileCollection

    @get:OutputFile
    abstract val summary: RegularFileProperty

    @TaskAction
    fun verify() {
        val sourceNames = kotlinSources.files.map { it.name }.toSet()
        val parser = DocumentBuilderFactory.newInstance()
        parser.setFeature("http://apache.org/xml/features/nonvalidating/load-external-dtd", false)
        val nodes = parser.newDocumentBuilder().parse(report.get().asFile)
            .getElementsByTagName("sourcefile")
        val counted = mutableSetOf<String>()
        var covered = 0
        var total = 0
        for (i in 0 until nodes.length) {
            val source = nodes.item(i) as Element
            val name = source.getAttribute("name")
            if (name !in sourceNames) continue
            val counters = source.getElementsByTagName("counter")
            val lines = (0 until counters.length).map { counters.item(it) as Element }
                .single { it.getAttribute("type") == "LINE" }
            val hits = lines.getAttribute("covered").toInt()
            covered += hits
            total += hits + lines.getAttribute("missed").toInt()
            counted.add(name)
        }
        check(counted == sourceNames && total > 0) { "JaCoCo report does not include all Vector Kotlin sources" }
        val percent = String.format(Locale.ROOT, "%.2f", covered * 100.0 / total)
        val result = "Vector Android Kotlin lines: $covered/$total ($percent%)"
        summary.get().asFile.apply {
            parentFile.mkdirs()
            writeText("$result\nSources: ${counted.sorted().joinToString()}\n")
        }
        logger.lifecycle(result)
        check(covered * 100 >= total * 90) { "Android Kotlin line coverage is below 90%" }
    }
}

tasks.register<VerifyVectorKotlinCoverage>("verifyX86_64DebugVectorKotlinCoverage") {
    dependsOn("createX86_64DebugAndroidTestCoverageReport")
    report.set(layout.buildDirectory.file("reports/coverage/androidTest/x86_64/debug/connected/report.xml"))
    summary.set(layout.buildDirectory.file("reports/coverage/vector-kotlin.txt"))
    kotlinSources.from(fileTree("src/main/java/io/github/nep1er/vector") { include("*.kt") })
}

android {
    compileSdk = 36
    namespace = "io.github.nep1er.vector"
    defaultConfig {
        applicationId = "io.github.nep1er.vector"
        minSdk = 24
        targetSdk = 36
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        // Destroying the last Tauri activity exits the process before the runner can save coverage.
        testInstrumentationRunnerArguments["waitForActivitiesToComplete"] = "false"
        versionCode = tauriProperties.getProperty("tauri.android.versionCode", "1").toInt()
        versionName = tauriProperties.getProperty("tauri.android.versionName", "1.0")
    }
    buildTypes {
        getByName("debug") {
            isDebuggable = true
            isJniDebuggable = true
            isMinifyEnabled = false
            enableAndroidTestCoverage = true
            packaging {
                if (!compactCoverageApk) {
                    jniLibs.keepDebugSymbols.add("*/arm64-v8a/*.so")
                    jniLibs.keepDebugSymbols.add("*/armeabi-v7a/*.so")
                    jniLibs.keepDebugSymbols.add("*/x86/*.so")
                    jniLibs.keepDebugSymbols.add("*/x86_64/*.so")
                }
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
    androidTestImplementation("com.fasterxml.jackson.core:jackson-databind:2.15.3")
    androidTestImplementation("androidx.test.espresso:espresso-core:3.5.0")
}

apply(from = file("tauri.build.gradle.kts"))
