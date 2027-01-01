package expo.modules.googleidentity

import androidx.credentials.ClearCredentialStateRequest
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.ClearCredentialException
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.GetCredentialProviderConfigurationException
import androidx.credentials.exceptions.NoCredentialException
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.google.android.libraries.identity.googleid.GoogleIdTokenParsingException
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Requests a Google ID token through Android Credential Manager. The nonce is a required argument,
 * so a token can never be requested without replay protection. Tokens are never logged.
 */
class GoogleIdentityModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("GoogleIdentity")

    AsyncFunction("requestIdToken") Coroutine { serverClientId: String, hashedNonce: String ->
      return@Coroutine requestIdToken(serverClientId, hashedNonce)
    }

    AsyncFunction("clearCredentialState") Coroutine { ->
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      try {
        CredentialManager.create(context).clearCredentialState(ClearCredentialStateRequest())
      } catch (error: ClearCredentialException) {
        throw CodedException("ERR_CLEAR_FAILED", "Could not clear the credential state", error)
      }
    }
  }

  /** Google's message names a wrong setup, for example "[28444] Developer console is not set up correctly". */
  private fun describe(error: GetCredentialException): String =
    "${error.type.substringAfterLast('.')}: ${error.errorMessage ?: "no message"}"

  private suspend fun requestIdToken(serverClientId: String, hashedNonce: String): String {
    val activity = appContext.currentActivity ?: throw Exceptions.MissingActivity()
    val option = GetSignInWithGoogleOption.Builder(serverClientId).setNonce(hashedNonce).build()
    val request = GetCredentialRequest.Builder().addCredentialOption(option).build()

    val credential = try {
      CredentialManager.create(activity).getCredential(activity, request).credential
    } catch (error: GetCredentialCancellationException) {
      throw CodedException("ERR_CANCELLED", describe(error), error)
    } catch (error: NoCredentialException) {
      throw CodedException("ERR_NO_ACCOUNT", describe(error), error)
    } catch (error: GetCredentialProviderConfigurationException) {
      throw CodedException("ERR_UNAVAILABLE", describe(error), error)
    } catch (error: GetCredentialException) {
      throw CodedException("ERR_SIGN_IN_FAILED", describe(error), error)
    }

    if (
      credential !is CustomCredential ||
      credential.type != GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL
    ) {
      throw CodedException("ERR_SIGN_IN_FAILED", "Unexpected credential type", null)
    }
    return try {
      GoogleIdTokenCredential.createFrom(credential.data).idToken
    } catch (error: GoogleIdTokenParsingException) {
      throw CodedException("ERR_SIGN_IN_FAILED", "Google returned an invalid credential", error)
    }
  }
}
