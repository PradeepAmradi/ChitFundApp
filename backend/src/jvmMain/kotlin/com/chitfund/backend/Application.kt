package com.chitfund.backend

import io.ktor.server.application.*
import io.ktor.server.engine.*
import io.ktor.server.netty.*
import com.chitfund.backend.plugins.*
import com.chitfund.backend.services.OAuthService
import com.chitfund.backend.worker.runWorker

fun main(args: Array<String>) = runBackend(args) { OAuthService() }

internal fun runBackend(args: Array<String>, oauth: () -> OAuthService) {
    if (args.contentEquals(arrayOf("--worker"))) return runWorker(oauth)
    val port = System.getenv("PORT")?.toInt() ?: 8080
    val host = System.getenv("HOST") ?: "0.0.0.0"
    embeddedServer(Netty, port = port, host = host) { module(oauth()) }
        .start(wait = true)
}

fun Application.module() = module(OAuthService())

private fun Application.module(oauth: OAuthService) {
    configureSerialization()
    configureDatabases()
    configureHTTP()
    configureSecurity()
    configureRateLimit()
    configureValidation()
    configureRouting(oauth)
}