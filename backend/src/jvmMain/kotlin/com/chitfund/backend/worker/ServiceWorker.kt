package com.chitfund.backend.worker

import com.chitfund.backend.plugins.configureDatabases
import com.chitfund.backend.plugins.validateRequest
import com.chitfund.backend.routes.OAuthExchangeRequest
import com.chitfund.backend.routes.OAuthProviderInfo
import com.chitfund.backend.routes.completeOAuthLogin
import com.chitfund.backend.services.*
import com.chitfund.shared.data.*
import com.chitfund.shared.utils.Result
import io.ktor.server.application.Application
import io.ktor.server.engine.applicationEngineEnvironment
import io.ktor.server.plugins.requestvalidation.ValidationResult
import kotlinx.coroutines.*
import kotlinx.coroutines.sync.Semaphore
import kotlinx.serialization.*
import kotlinx.serialization.json.*

// A private, line-framed service boundary, not an HTTP listener. Only stdout is protocol.
@Serializable
private data class Command(
    val id: Long, val operation: String, val body: String = "",
    val key: String = "", val user: String = "", val baseUrl: String = "", val state: String = ""
)

@Serializable
private data class Reply(val kind: String, val value: JsonElement = JsonNull, val message: String = "")

private val json = Json { ignoreUnknownKeys = true; isLenient = true }
private inline fun <reified T> value(data: T) = Reply("ok", json.encodeToJsonElement(data))
private inline fun <reified T> result(data: Result<T>): Reply = when (data) {
    is Result.Success -> value(data.data)
    is Result.Error -> Reply("error", message = data.message)
}

private class InvalidBody : Exception()
private inline fun <reified T> Command.decode(): T = try {
    json.decodeFromString(body)
} catch (e: SerializationException) {
    throw InvalidBody()
}
private class InvalidInput(message: String) : Exception(message)
private fun checkInput(result: ValidationResult) {
    if (result is ValidationResult.Invalid) throw InvalidInput(result.reasons.joinToString())
}

private class Services(private val oauth: OAuthService) {
    private val auth = AuthService()
    private val chits = ChitService()
    private val users = UserService()

    suspend fun execute(c: Command): Reply = when (c.operation) {
        "login" -> c.decode<LoginRequest>().let {
            checkInput(validateRequest(it))
            synchronized(auth) { result(auth.initiateLogin(it)) }
        }
        "verifyOtp" -> c.decode<VerifyOtpRequest>().let {
            checkInput(validateRequest(it))
            synchronized(auth) { result(auth.verifyOtp(it)) }
        }
        "verifyToken" -> value(auth.verifyToken(c.key))
        "refresh" -> when (val tokens = auth.refreshAccessToken(c.decode<RefreshTokenRequest>().refreshToken)) {
            is Result.Success -> Reply("ok")
            is Result.Error -> Reply("error", message = tokens.message)
        }
        "profile" -> result(users.getUserProfile(c.user))
        "list" -> result(chits.getChitsByUser(c.user))
        "get" -> result(chits.getChitById(c.key))
        "create" -> c.decode<CreateChitRequest>().let {
            checkInput(validateRequest(it))
            result(chits.createChit(it, c.user))
        }
        "invite" -> result(chits.inviteMember(c.key, c.decode<InviteMemberRequest>()))
        "join" -> { c.decode<JoinChitRequest>(); result(chits.joinChit(c.key, c.user)) }
        "providers" -> value(listOf("google" to oauth.isGoogleConfigured(), "microsoft" to oauth.isMicrosoftConfigured()).map {
            OAuthProviderInfo(it.first, it.second, if (it.second) "/api/v1/auth/oauth/${it.first}" else null)
        })
        "googleStart" -> if (oauth.isGoogleConfigured()) value(oauth.buildGoogleAuthUrl(c.baseUrl)) else Reply("disabled")
        "microsoftStart" -> if (oauth.isMicrosoftConfigured()) value(oauth.buildMicrosoftAuthUrl(c.baseUrl)) else Reply("disabled")
        "googleCallback" -> value(oauth.handleGoogleCallback(c.key, c.state, c.baseUrl))
        "microsoftCallback" -> value(oauth.handleMicrosoftCallback(c.key, c.state, c.baseUrl))
        "exchange" -> value(completeOAuthLogin(oauth.consumeExchangeCode(c.decode<OAuthExchangeRequest>().code), auth))
        else -> error("Unknown service operation")
    }
}

internal fun runWorker(oauth: () -> OAuthService) {
    val output = System.out
    System.setOut(System.err)
    val application = Application(applicationEngineEnvironment {})
    application.configureDatabases()
    val services = Services(oauth())
    output.println("""{"ready":true}""")
    val slots = Semaphore(16)
    runBlocking {
        val input = System.`in`.bufferedReader(Charsets.UTF_8)
        while (true) {
            val line = input.readLine() ?: break
            val command = json.decodeFromString<Command>(line)
            slots.acquire()
            launch(Dispatchers.IO) {
                try {
                    val reply = try {
                        services.execute(command)
                    } catch (e: InvalidBody) {
                        application.environment.log.info("Invalid request body for ${command.operation}")
                        Reply("invalidBody")
                    } catch (e: InvalidInput) {
                        application.environment.log.info("Validation failed for ${command.operation}: ${e.message}")
                        Reply("invalidInput", message = e.message.orEmpty())
                    } catch (e: SecurityException) {
                        Reply("denied", message = e.message.orEmpty())
                    } catch (e: Exception) {
                        application.environment.log.error("Service operation ${command.operation} failed", e)
                        Reply("failed", message = e.message.orEmpty())
                    }
                    output.println(buildJsonObject {
                        put("id", command.id)
                        put("reply", json.encodeToJsonElement(reply))
                    })
                } finally {
                    slots.release()
                }
            }
        }
    }
    application.dispose()
}
