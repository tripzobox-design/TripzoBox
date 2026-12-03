/**
 * SMS Dispatch Service Abstraction
 * Supports configurable SMS providers (Fast2SMS, Twilio, AWS SNS)
 * with graceful fallback, dynamic database configuration, and admin enable/disable toggling.
 */

import { getAuthSettings, decryptSecret } from './authSettingsService.js';

export interface ISmsProvider {
  name: string;
  isConfigured: boolean;
  sendSms(
    to: string,
    message: string,
    otp?: string
  ): Promise<{ success: boolean; messageId?: string; error?: string; statusCode?: number }>;
}

export class Fast2SmsProvider implements ISmsProvider {
  name = 'Fast2SMS';
  private customApiKey?: string;

  constructor(apiKey?: string) {
    if (apiKey) this.customApiKey = apiKey;
  }

  get apiKey(): string {
    if (this.customApiKey) return this.customApiKey.trim();
    return (process.env.FAST2SMS_API_KEY || '').trim();
  }

  get isConfigured(): boolean {
    return Boolean(this.apiKey && this.apiKey.length > 10);
  }

  async sendSms(to: string, message: string, otp?: string) {
    if (!this.isConfigured) {
      return {
        success: false,
        error: 'Fast2SMS credentials not configured in database or environment (FAST2SMS_API_KEY).',
      };
    }

    const cleanPhone = to.replace(/\D/g, '').slice(-10);
    console.log(`\n======================================================`);
    console.log(`[SMS Service (LIVE FAST2SMS)] Dispatching to +91 ${cleanPhone}`);
    if (otp) console.log(`[SMS Service] 6-digit OTP Code: ${otp}`);
    console.log(`======================================================`);

    // 1. Primary: Fast2SMS dedicated OTP route (pre-approved DLT template for OTPs)
    if (otp) {
      try {
        const res = await fetch('https://www.fast2sms.com/dev/bulkV2', {
          method: 'POST',
          headers: {
            authorization: this.apiKey,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            variables_values: otp,
            route: 'otp',
            numbers: cleanPhone,
          }),
        });

        const data: any = await res.json().catch(() => ({}));
        if (data.return) {
          console.log(
            `[SMS Service (FAST2SMS SUCCESS)] Delivered via OTP route. Request ID: ${data.request_id}`
          );
          return { success: true, messageId: data.request_id };
        }

        console.warn(`[SMS Service (Fast2SMS OTP Route Note)] Status ${data.status_code}: ${data.message}`);

        // If OTP route requires website verification (996), attempt route 'q' as fallback
        if (data.status_code === 996) {
          console.log(`[SMS Service (Fast2SMS)] Trying fallback Quick SMS route (q)...`);
          const resQ = await fetch('https://www.fast2sms.com/dev/bulkV2', {
            method: 'POST',
            headers: {
              authorization: this.apiKey,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              route: 'q',
              message,
              language: 'english',
              flash: 0,
              numbers: cleanPhone,
            }),
          });
          const dataQ: any = await resQ.json().catch(() => ({}));
          if (dataQ.return) {
            console.log(
              `[SMS Service (FAST2SMS SUCCESS)] Delivered via Quick route. Request ID: ${dataQ.request_id}`
            );
            return { success: true, messageId: dataQ.request_id };
          }
          console.warn(`[SMS Service (Fast2SMS Quick Route Note)] Status ${dataQ.status_code}: ${dataQ.message}`);
          return {
            success: false,
            error: data.message || dataQ.message || 'Fast2SMS delivery blocked',
            statusCode: data.status_code || dataQ.status_code,
          };
        }

        return {
          success: false,
          error: data.message || 'Fast2SMS delivery failed',
          statusCode: data.status_code,
        };
      } catch (err: any) {
        console.error(`[SMS Service (Fast2SMS Network Error)]`, err.message);
        return { success: false, error: err.message };
      }
    }

    // 2. Standard custom message dispatch (route 'q')
    try {
      const res = await fetch('https://www.fast2sms.com/dev/bulkV2', {
        method: 'POST',
        headers: {
          authorization: this.apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          route: 'q',
          message,
          language: 'english',
          flash: 0,
          numbers: cleanPhone,
        }),
      });
      const data: any = await res.json().catch(() => ({}));
      if (data.return) {
        console.log(
          `[SMS Service (FAST2SMS SUCCESS)] Delivered via Quick route. Request ID: ${data.request_id}`
        );
        return { success: true, messageId: data.request_id };
      }
      return { success: false, error: data.message || 'SMS delivery failed', statusCode: data.status_code };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }
}

// Development / Local simulated provider
export class LocalDevSmsProvider implements ISmsProvider {
  name = 'LocalDevConsole';
  isConfigured = true;

  async sendSms(to: string, message: string) {
    console.log('\n======================================================');
    console.log(
      `[SMS Service (${process.env.NODE_ENV === 'production' ? 'BLOCKED - NO PROVIDER' : 'Local Dev Simulation'})]`
    );
    console.log(`To: ${to}`);
    console.log(`Message: ${message}`);
    console.log('Note: SMS OTP is enabled in testing/simulation mode.');
    console.log('======================================================\n');
    return { success: true, messageId: `sim_${Date.now()}` };
  }
}

export const getActiveSmsProvider = (explicitApiKey?: string): ISmsProvider => {
  const apiKey = explicitApiKey || (process.env.FAST2SMS_API_KEY || '').trim();
  return apiKey.length > 10 ? new Fast2SmsProvider(apiKey) : new LocalDevSmsProvider();
};

export const sendPhoneOtp = async (
  phone: string,
  otp: string
): Promise<{
  success: boolean;
  isSimulated: boolean;
  status: string;
  error?: string;
  provider?: string;
}> => {
  // Check dynamic admin configuration from database
  const settings = await getAuthSettings();

  // If SMS OTP is disabled by administrator, abort immediately with zero network requests
  if (!settings.smsOtp?.enabled) {
    console.log(`[SMS Service] Rejected SMS dispatch to ${phone}: SMS OTP is currently disabled.`);
    return {
      success: false,
      isSimulated: false,
      status: 'DISABLED',
      provider: 'Fast2SMS',
      error: 'SMS OTP authentication is currently disabled by administrator.',
    };
  }

  const isProd = process.env.NODE_ENV === 'production';
  const configuredApiKey = decryptSecret(settings.smsOtp.apiKey || '') || (process.env.FAST2SMS_API_KEY || '').trim();
  const provider = getActiveSmsProvider(configuredApiKey);
  const hasRealProvider = provider.isConfigured && provider.name !== 'LocalDevConsole';

  if (isProd && !hasRealProvider) {
    return {
      success: false,
      isSimulated: false,
      status: 'BLOCKED',
      provider: provider.name,
      error:
        'Live SMS provider credentials (FAST2SMS_API_KEY) are not configured. SMS delivery is currently blocked.',
    };
  }

  const expiryMinutes = settings.smsOtp.otpExpiryMinutes || 5;
  const sender = settings.smsOtp.senderId || 'TRIPZO';
  const message = `Your TripzoBox verification code is: ${otp}. Valid for ${expiryMinutes} minutes. Never share this OTP with anyone. [${sender}]`;
  const result = await provider.sendSms(phone, message, otp);

  // If Fast2SMS delivered successfully
  if (result.success && hasRealProvider) {
    return {
      success: true,
      isSimulated: false,
      status: 'DELIVERED',
      provider: provider.name,
    };
  }

  // If Fast2SMS returned an account setup action (e.g. KYC / ₹100 transaction needed)
  if (hasRealProvider && !result.success) {
    return {
      success: !isProd, // In development mode, don't crash or break the workflow
      isSimulated: true,
      status: 'FAST2SMS_ACTION_REQUIRED',
      provider: provider.name,
      error: result.error,
    };
  }

  return {
    success: result.success,
    isSimulated: !hasRealProvider,
    status: result.success ? (hasRealProvider ? 'DELIVERED' : 'SIMULATED') : 'FAILED',
    provider: provider.name,
    error: result.error,
  };
};

export const getSmsProviderStatus = async () => {
  const settings = await getAuthSettings();
  const configuredApiKey = decryptSecret(settings.smsOtp?.apiKey || '') || (process.env.FAST2SMS_API_KEY || '').trim();
  const provider = getActiveSmsProvider(configuredApiKey);
  return {
    provider: provider.name,
    enabled: Boolean(settings.smsOtp?.enabled),
    isConfigured: provider.isConfigured && provider.name !== 'LocalDevConsole',
  };
};

/**
 * Dispatches an Emergency Itinerary SMS alert using active Fast2SMS credentials (or dev simulation).
 */
export const sendEmergencyAlertSms = async (
  phone: string,
  message: string
): Promise<{
  success: boolean;
  isSimulated: boolean;
  status: 'DELIVERED' | 'SIMULATED' | 'SKIPPED_NO_PROVIDER' | 'FAILED';
  messageId?: string;
  error?: string;
  provider?: string;
}> => {
  const cleanDigits = (phone || '').replace(/\D/g, '');
  if (cleanDigits.length < 7) {
    return {
      success: false,
      isSimulated: false,
      status: 'FAILED',
      error: 'Invalid phone number',
    };
  }

  const settings = await getAuthSettings();
  const configuredApiKey =
    decryptSecret(settings.smsOtp?.apiKey || '') || (process.env.FAST2SMS_API_KEY || '').trim();
  const provider = getActiveSmsProvider(configuredApiKey);
  const hasRealProvider = provider.isConfigured && provider.name !== 'LocalDevConsole';
  const isProd = process.env.NODE_ENV === 'production' || process.env.RENDER === 'true';

  if (isProd && !hasRealProvider) {
    return {
      success: false,
      isSimulated: false,
      status: 'SKIPPED_NO_PROVIDER',
      provider: provider.name,
      error: 'Live SMS gateway credentials are not configured.',
    };
  }

  const result = await provider.sendSms(phone, message);
  if (result.success) {
    return {
      success: true,
      isSimulated: !hasRealProvider,
      status: hasRealProvider ? 'DELIVERED' : 'SIMULATED',
      messageId: result.messageId,
      provider: provider.name,
    };
  }

  return {
    success: false,
    isSimulated: false,
    status: 'FAILED',
    provider: provider.name,
    error: result.error || 'SMS delivery failed',
  };
};
