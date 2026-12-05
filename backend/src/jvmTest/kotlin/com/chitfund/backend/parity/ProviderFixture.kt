package com.chitfund.backend.parity

import com.chitfund.backend.runBackend
import com.chitfund.backend.services.OAuthService
import io.ktor.client.engine.okhttp.*
import io.ktor.http.parseQueryString
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import java.security.MessageDigest
import java.util.Base64

// Test-only entry point. All provider traffic stops at this transport; the actual
// callback, state, exchange, account transaction and JWT code still run in both hosts.
fun main(args: Array<String>) = runBackend(args) {
    OAuthService(engine = OkHttp.create {
        addInterceptor { chain ->
            val request = chain.request()
            val data = when (request.method to request.url.toString()) {
                "POST" to "https://oauth2.googleapis.com/token",
                "POST" to "https://login.microsoftonline.com/common/oauth2/v2.0/token" ->
                    """{"access_token":"fixture-access"}"""
                "GET" to "https://www.googleapis.com/oauth2/v3/userinfo" ->
                    """{"sub":"fixture-google","email":"owner@example.test","name":"Parity Owner"}"""
                "GET" to "https://graph.microsoft.com/v1.0/me" ->
                    """{"id":"fixture-ms","mail":"owner@example.test","displayName":"Parity Owner"}"""
                else -> error("Unexpected provider request")
            }
            if (request.method == "POST") {
                val buffer = Buffer()
                request.body!!.writeTo(buffer)
                val form = parseQueryString(buffer.readUtf8())
                val challenge = MessageDigest.getInstance("SHA-256").digest(form["code_verifier"]!!.toByteArray())
                check(form["code"] == Base64.getUrlEncoder().withoutPadding().encodeToString(challenge))
                check(form["grant_type"] == "authorization_code" && form["client_id"] == "parity-fixture")
                check(form["redirect_uri"]!!.startsWith("https://backend.example.test/api/v1/auth/oauth/"))
            } else check(request.header("Authorization") == "Bearer fixture-access")
            Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(200).message("OK")
                .header("Content-Type", "application/json")
                .body(data.toResponseBody("application/json".toMediaType())).build()
        }
    })
}
