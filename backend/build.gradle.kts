plugins {
    alias(libs.plugins.kotlinMultiplatform)
    alias(libs.plugins.ktor)
    alias(libs.plugins.kotlinSerialization)
    application
}

kotlin {
    jvm {
        jvmToolchain(17)
        withJava()
        compilations.all {
            kotlinOptions {
                jvmTarget = "17"
            }
        }
    }
    
    sourceSets {
        val jvmMain by getting {
            dependencies {
                implementation(project(":shared"))
                implementation(libs.ktor.server.core)
                implementation(libs.ktor.server.netty)
                implementation(libs.ktor.server.content.negotiation)
                implementation(libs.ktor.serialization.kotlinx.json)
                implementation(libs.ktor.server.cors)
                implementation(libs.ktor.server.auth)
                implementation(libs.ktor.server.auth.jwt)
                implementation(libs.ktor.server.default.headers)
                implementation(libs.ktor.server.request.validation)
                implementation(libs.exposed.core)
                implementation(libs.exposed.dao)
                implementation(libs.exposed.jdbc)
                implementation(libs.exposed.java.time)
                implementation(libs.postgresql)
                implementation(libs.hikari)
                implementation(libs.java.jwt)
                implementation(libs.h2.database)
                implementation(libs.logback)
                // HTTP client for OAuth2 token exchange with Google/Microsoft
                implementation(libs.ktor.client.core)
                implementation(libs.ktor.client.content.negotiation)
                implementation(libs.ktor.client.okhttp)
            }
        }
        val jvmTest by getting {
            dependencies {
                implementation(libs.ktor.server.tests)
                implementation(libs.kotlin.test.junit)
            }
        }
    }
}

application {
    mainClass.set("com.chitfund.backend.ApplicationKt")
    applicationDefaultJvmArgs = listOf("-Dio.ktor.development=true")
}

// Configure the run task to use the JVM target
tasks.named("run") {
    dependsOn("jvmJar")
}

ktor {
    fatJar {
        archiveFileName.set("chitfund-backend.jar")
    }
}

tasks.register<Jar>("parityFixtureJar") {
    dependsOn("jvmTestClasses", "buildFatJar")
    from(kotlin.targets["jvm"].compilations["test"].output.allOutputs)
    include("com/chitfund/backend/parity/**")
    archiveFileName.set("parity-fixture.jar")
    manifest.attributes("Main-Class" to "com.chitfund.backend.parity.ProviderFixtureKt",
        "Class-Path" to "chitfund-backend.jar")
}