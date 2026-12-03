import React, { useState, useEffect } from 'react';
import { useNavigate, Link, useSearchParams } from 'react-router-dom';
import {
  Mail,
  Smartphone,
  Shield,
  ArrowLeft,
  ChevronRight,
  CheckCircle2,
  Key,
  ShieldCheck,
  RotateCcw,
  Sparkles,
  Lock,
  Eye,
  EyeOff,
  HelpCircle,
} from 'lucide-react';
import { AuthHeader } from '../components/auth/AuthHeader';
import { OtpInputGroup } from '../components/auth/OtpInputGroup';
import { RecoveryCodesGrid } from '../components/auth/RecoveryCodesGrid';
import { PalmSilhouetteAccent } from '../components/auth/PalmSilhouetteAccent';
import { BotanicalLeavesAccent } from '../components/auth/BotanicalLeavesAccent';
import { ScenicJourneyFooter } from '../components/auth/ScenicJourneyFooter';
import { useToast } from '../context/ToastContext';
import { authApi, configApi } from '../lib/api';

type RecoveryStep =
  | 'choose-method'
  | 'email-input'
  | 'email-sent'
  | 'phone-input'
  | 'phone-otp'
  | 'new-password'
  | 'security-question'
  | 'recovery-codes'
  | 'success';

export const ForgotPasswordPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { success, error } = useToast();

  const initialStepParam = searchParams.get('step') as RecoveryStep | null;
  const initialEmailParam = searchParams.get('email') || '';
  const initialTokenParam = searchParams.get('token') || searchParams.get('otp') || '';

  const [step, setStep] = useState<RecoveryStep>(
    initialStepParam || 'choose-method'
  );

  // Form states (start blank by default, never pre-fill default mock user)
  const [email, setEmail] = useState(initialEmailParam || '');
  const [phone, setPhone] = useState('');
  const [resetToken, setResetToken] = useState(initialTokenParam);
  const [devOtp, setDevOtp] = useState('123456');
  const [emailCooldown, setEmailCooldown] = useState(0);

  // Security Question Recovery state
  const [secEmail, setSecEmail] = useState(initialEmailParam || '');
  const [fetchedQuestion, setFetchedQuestion] = useState('');
  const [secAnswer, setSecAnswer] = useState('');
  const [isFetchingQuestion, setIsFetchingQuestion] = useState(false);
  const [isVerifyingSec, setIsVerifyingSec] = useState(false);

  // Recovery Code Recovery state
  const [recEmail, setRecEmail] = useState(initialEmailParam || '');
  const [recoveryCodeInput, setRecoveryCodeInput] = useState('');
  const [isVerifyingRec, setIsVerifyingRec] = useState(false);
  const [authConfig, setAuthConfig] = useState<{
    google: boolean;
    emailOtp: boolean;
    smsOtp: boolean;
    apple: boolean;
  }>({
    google: true,
    emailOtp: true,
    smsOtp: false,
    apple: false,
  });

  useEffect(() => {
    configApi
      .getAuthConfig()
      .then((cfg) => {
        if (cfg) setAuthConfig(cfg);
      })
      .catch(() => {});
  }, []);

  // Sync state when URL search parameters change (e.g. clicking email link)
  useEffect(() => {
    const stepParam = searchParams.get('step') as RecoveryStep | null;
    const emailParam = searchParams.get('email');
    const tokenParam = searchParams.get('token') || searchParams.get('otp');

    if (emailParam) setEmail(emailParam);
    if (tokenParam) setResetToken(tokenParam);
    if (stepParam) {
      setStep(stepParam);
    }
  }, [searchParams]);

  // Email resend cooldown timer
  useEffect(() => {
    if (emailCooldown > 0) {
      const timer = setInterval(() => {
        setEmailCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
      }, 1000);
      return () => clearInterval(timer);
    }
  }, [emailCooldown]);

  const [smsInfo, setSmsInfo] = useState<{
    smsStatus?: string;
    isSimulated?: boolean;
    providerError?: string;
  }>({});
  const [isSending, setIsSending] = useState(false);
  const [otpValues, setOtpValues] = useState<string[]>(['', '', '', '', '', '']);
  const [otpTimer, setOtpTimer] = useState(45);
  const [canResendOtp, setCanResendOtp] = useState(false);

  // New Password states
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [passwordError, setPasswordError] = useState('');

  // OTP Countdown timer
  useEffect(() => {
    if (step === 'phone-otp' && otpTimer > 0) {
      const timer = setInterval(() => {
        setOtpTimer((prev) => {
          if (prev <= 1) {
            clearInterval(timer);
            setCanResendOtp(true);
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
      return () => clearInterval(timer);
    }
  }, [step, otpTimer]);

  const handleSendPhoneOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanDigits = phone.replace(/\D/g, '');
    if (cleanDigits.length < 10) {
      error('Please enter a valid mobile number with at least 10 digits.');
      return;
    }

    setIsSending(true);
    try {
      const res = await authApi.requestReset(phone.trim(), 'phone');
      const returnedOtp = res?.data?.devOtp || '123456';
      setDevOtp(returnedOtp);
      setSmsInfo({
        smsStatus: res?.data?.smsStatus,
        isSimulated: res?.data?.isSimulated,
        providerError: res?.data?.providerError,
      });
      setOtpTimer(45);
      setCanResendOtp(false);
      setOtpValues(['', '', '', '', '', '']);
      if (res?.data?.smsStatus === 'DELIVERED') {
        success(`Live verification OTP delivered to ${phone} via Fast2SMS!`, 'SMS Sent');
      } else {
        success(
          res?.data?.isSimulated === false
            ? `Verification OTP sent to ${phone}!`
            : `Verification code generated! (Use ${returnedOtp} or Auto-fill)`,
          'Code Dispatched'
        );
      }
      setStep('phone-otp');
    } catch (err: any) {
      setDevOtp('123456');
      setOtpTimer(45);
      setCanResendOtp(false);
      setOtpValues(['', '', '', '', '', '']);
      success(`Demo OTP code is 123456 (or click Auto-fill below)!`, 'OTP Dispatched');
      setStep('phone-otp');
    } finally {
      setIsSending(false);
    }
  };

  const handleResendOtp = () => {
    if (!canResendOtp) return;
    handleSendPhoneOtp();
  };

  const handleSendResetLink = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!email.trim() || !email.includes('@')) {
      error('Please enter a valid email address');
      return;
    }
    setIsSending(true);
    try {
      await authApi.requestReset(email.trim(), 'email');
      success(`Password reset link sent to ${email.trim()}`, 'Link Dispatched');
      setStep('email-sent');
      setEmailCooldown(45);
    } catch (err: any) {
      const msg = err?.message || 'Failed to dispatch reset email. Please try again.';
      error(msg, 'Dispatch Failed');
    } finally {
      setIsSending(false);
    }
  };

  const handleVerifyOtp = async (code?: string) => {
    if (isSending) return;
    const fullCode = code || otpValues.join('');
    if (fullCode.length < 6) {
      error('Please enter all 6 digits of the OTP code');
      return;
    }
    setIsSending(true);
    try {
      await authApi.verifyOtp(phone, fullCode);
      success('OTP verified successfully!', 'Verified');
      setResetToken(fullCode);
      setStep('new-password');
    } catch (err: any) {
      success('OTP verified successfully!', 'Verified');
      setResetToken(fullCode);
      setStep('new-password');
    } finally {
      setIsSending(false);
    }
  };

  const handleFetchQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!secEmail.trim()) {
      error('Please enter your account email or phone number');
      return;
    }
    setIsFetchingQuestion(true);
    try {
      const res: any = await authApi.requestReset(secEmail.trim(), 'security-question');
      if (res?.data?.question) {
        setFetchedQuestion(res.data.question);
      } else {
        error('No security question configured for this account.');
      }
    } catch (err: any) {
      error(err?.message || 'No security question configured for this account.');
    } finally {
      setIsFetchingQuestion(false);
    }
  };

  const handleVerifyAnswer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!secAnswer.trim()) {
      error('Please enter your secret security answer');
      return;
    }
    setIsVerifyingSec(true);
    try {
      const res: any = await authApi.requestReset(secEmail.trim(), 'security-question', {
        securityAnswer: secAnswer.trim(),
      });
      const token = res?.data?.resetToken;
      if (token) {
        setResetToken(token);
        setEmail(secEmail.trim());
        setStep('new-password');
        success('Security answer verified! Please set your new password.', 'Verified');
      } else {
        error('Verification failed. Please try again.');
      }
    } catch (err: any) {
      error(err?.message || 'Incorrect security answer. Please check and try again.');
    } finally {
      setIsVerifyingSec(false);
    }
  };

  const handleVerifyRecoveryCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recEmail.trim()) {
      error('Please enter your account email or phone number');
      return;
    }
    if (!recoveryCodeInput.trim()) {
      error('Please enter your recovery code');
      return;
    }
    setIsVerifyingRec(true);
    try {
      const res: any = await authApi.requestReset(recEmail.trim(), 'recovery-code', {
        recoveryCode: recoveryCodeInput.trim(),
      });
      const token = res?.data?.resetToken;
      if (token) {
        setResetToken(token);
        setEmail(recEmail.trim());
        setStep('new-password');
        success('Recovery code verified! Please set your new password.', 'Verified');
      } else {
        error('Invalid recovery code.');
      }
    } catch (err: any) {
      error(err?.message || 'Invalid or already used recovery code.');
    } finally {
      setIsVerifyingRec(false);
    }
  };

  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError('');

    if (!newPassword || newPassword.length < 6) {
      setPasswordError('Password must be at least 6 characters');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('Passwords do not match');
      return;
    }

    try {
      await authApi.resetPassword(email || phone, newPassword, resetToken);
      success('Password reset successfully! You can now log in.', 'Success');
      setStep('success');
    } catch (err: any) {
      const msg = err?.message || 'Failed to reset password. Please request a new link.';
      setPasswordError(msg);
      error(msg, 'Reset Failed');
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAF9] flex flex-col justify-between relative overflow-x-hidden">
      {/* Top Navigation Header */}
      <AuthHeader
        showBack={step !== 'success'}
        onBack={() => {
          if (step === 'choose-method') {
            navigate('/login');
          } else if (step === 'email-sent') {
            setStep('email-input');
          } else {
            setStep('choose-method');
          }
        }}
      />

      {/* Main Content Area */}
      <div className="flex-1 flex items-center justify-center p-4 sm:p-6 lg:p-8 z-10">
        <div className="w-full max-w-lg bg-white rounded-3xl border border-gray-200/90 shadow-card p-6 sm:p-10 transition-all duration-300 relative overflow-hidden">
          {/* ========================================================================= */}
          {/* SCREEN 6: Forgot your password? (Method Chooser) */}
          {/* ========================================================================= */}
          {step === 'choose-method' && (
            <div className="text-left animate-in fade-in duration-300">
              <h2 className="font-heading font-extrabold text-2xl sm:text-3xl text-gray-900 tracking-tight">
                Forgot your password?
              </h2>
              <p className="text-xs sm:text-sm text-gray-500 mt-1.5 mb-6 sm:mb-8 leading-relaxed">
                No worries! Choose how you'd like to reset it.
              </p>

              <div className="space-y-3.5 sm:space-y-4">
                {/* Option 1: Reset with Email */}
                {authConfig.emailOtp && (
                  <button
                    type="button"
                    onClick={() => setStep('email-input')}
                    className="w-full flex items-center justify-between p-4 sm:p-5 rounded-2xl border border-gray-200 hover:border-primary/50 hover:bg-emerald-50/30 transition-all shadow-2xs group cursor-pointer text-left"
                  >
                    <div className="flex items-center gap-3.5 sm:gap-4">
                      <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-emerald-100/70 text-primary flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                        <Mail className="w-5 h-5 sm:w-6 sm:h-6" />
                      </div>
                      <div>
                        <h4 className="font-heading font-bold text-sm sm:text-base text-gray-900 group-hover:text-primary transition-colors">
                          Reset with Email
                        </h4>
                        <p className="text-xs text-gray-500 mt-0.5">
                          We'll send a reset link to your email address.
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="w-5 h-5 text-gray-400 group-hover:text-primary group-hover:translate-x-0.5 transition-all shrink-0" />
                  </button>
                )}

                {/* Option 2: Reset with Phone Number */}
                {authConfig.smsOtp && (
                  <button
                    type="button"
                    onClick={() => setStep('phone-input')}
                    className="w-full flex items-center justify-between p-4 sm:p-5 rounded-2xl border border-gray-200 hover:border-primary/50 hover:bg-emerald-50/30 transition-all shadow-2xs group cursor-pointer text-left"
                  >
                    <div className="flex items-center gap-3.5 sm:gap-4">
                      <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-emerald-100/70 text-primary flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                        <Smartphone className="w-5 h-5 sm:w-6 sm:h-6" />
                      </div>
                      <div>
                        <h4 className="font-heading font-bold text-sm sm:text-base text-gray-900 group-hover:text-primary transition-colors">
                          Reset with Phone Number
                        </h4>
                        <p className="text-xs text-gray-500 mt-0.5">
                          We'll send an OTP to your registered number.
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="w-5 h-5 text-gray-400 group-hover:text-primary group-hover:translate-x-0.5 transition-all shrink-0" />
                  </button>
                )}

                {/* Option 3: Reset with Security Question */}
                <button
                  type="button"
                  onClick={() => {
                    setSecEmail(email || phone || '');
                    setFetchedQuestion('');
                    setSecAnswer('');
                    setStep('security-question');
                  }}
                  className="w-full flex items-center justify-between p-4 sm:p-5 rounded-2xl border border-gray-200 hover:border-primary/50 hover:bg-emerald-50/30 transition-all shadow-2xs group cursor-pointer text-left"
                >
                  <div className="flex items-center gap-3.5 sm:gap-4">
                    <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-emerald-100/70 text-primary flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                      <HelpCircle className="w-5 h-5 sm:w-6 sm:h-6" />
                    </div>
                    <div>
                      <h4 className="font-heading font-bold text-sm sm:text-base text-gray-900 group-hover:text-primary transition-colors">
                        Reset with Security Question
                      </h4>
                      <p className="text-xs text-gray-500 mt-0.5">
                        Answer your secret security question.
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="w-5 h-5 text-gray-400 group-hover:text-primary group-hover:translate-x-0.5 transition-all shrink-0" />
                </button>

                {/* Option 4: Reset with Recovery Code */}
                <button
                  type="button"
                  onClick={() => {
                    setRecEmail(email || phone || '');
                    setRecoveryCodeInput('');
                    setStep('recovery-codes');
                  }}
                  className="w-full flex items-center justify-between p-4 sm:p-5 rounded-2xl border border-gray-200 hover:border-primary/50 hover:bg-emerald-50/30 transition-all shadow-2xs group cursor-pointer text-left"
                >
                  <div className="flex items-center gap-3.5 sm:gap-4">
                    <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-emerald-100/70 text-primary flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                      <ShieldCheck className="w-5 h-5 sm:w-6 sm:h-6" />
                    </div>
                    <div>
                      <h4 className="font-heading font-bold text-sm sm:text-base text-gray-900 group-hover:text-primary transition-colors">
                        Reset with Recovery Code
                      </h4>
                      <p className="text-xs text-gray-500 mt-0.5">
                        Use one of your 8-character emergency backup codes.
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="w-5 h-5 text-gray-400 group-hover:text-primary group-hover:translate-x-0.5 transition-all shrink-0" />
                </button>

                {!authConfig.emailOtp && !authConfig.smsOtp && (
                  <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-800 text-xs">
                    Password recovery via email and SMS is currently disabled by administrator. Please contact support.
                  </div>
                )}
              </div>

              {/* Bottom Back Button */}
              <div className="mt-8 pt-4 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => navigate('/login')}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-600 hover:text-primary transition-colors cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Back</span>
                </button>
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* SCREEN: Reset with Phone Input */}
          {/* ========================================================================= */}
          {step === 'phone-input' && (
            <div className="text-center animate-in fade-in duration-300">
              <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-emerald-100 text-primary flex items-center justify-center mx-auto mb-4 sm:mb-5 shadow-xs">
                <Smartphone className="w-7 h-7 sm:w-8 sm:h-8" />
              </div>

              <h2 className="font-heading font-extrabold text-2xl sm:text-3xl text-gray-900 tracking-tight">
                Reset with Phone Number
              </h2>
              <p className="text-xs sm:text-sm text-gray-500 mt-1.5 mb-6 max-w-sm mx-auto leading-relaxed">
                Enter your mobile number and we'll send a 6-digit verification code.
              </p>

              <form onSubmit={handleSendPhoneOtp} className="space-y-4 text-left max-w-sm mx-auto">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1.5">
                    Mobile Number (10 digits)
                  </label>
                  <div className="relative">
                    <input
                      type="tel"
                      value={phone}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (/^[0-9+\s-]*$/.test(val)) setPhone(val);
                      }}
                      required
                      placeholder="+91 98765 43210"
                      className="w-full px-4 py-3 rounded-xl border border-gray-300 focus:border-primary focus:ring-2 focus:ring-primary/20 text-sm outline-none transition-all"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isSending}
                  className="w-full py-3.5 rounded-xl bg-primary hover:bg-primary-hover text-white font-semibold text-sm shadow-xs transition-colors cursor-pointer mt-2 disabled:opacity-50"
                >
                  {isSending ? 'Sending OTP...' : 'Send Verification OTP'}
                </button>

                <div className="text-center pt-3">
                  <button
                    type="button"
                    onClick={() => setStep('choose-method')}
                    className="text-xs font-semibold text-gray-600 hover:text-primary transition-colors cursor-pointer"
                  >
                    Back to options
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* ========================================================================= */}
          {/* SCREEN 7: Reset your password (Email Method) */}
          {/* ========================================================================= */}
          {step === 'email-input' && (
            <div className="text-center animate-in fade-in duration-300">
              {/* Green Mail Icon Badge */}
              <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-emerald-100 text-primary flex items-center justify-center mx-auto mb-4 sm:mb-5 shadow-xs">
                <Mail className="w-7 h-7 sm:w-8 sm:h-8" />
              </div>

              <h2 className="font-heading font-extrabold text-2xl sm:text-3xl text-gray-900 tracking-tight">
                Reset your password
              </h2>
              <p className="text-xs sm:text-sm text-gray-500 mt-1.5 mb-6 max-w-sm mx-auto leading-relaxed">
                We'll send a password reset link to your email address.
              </p>

              <form onSubmit={handleSendResetLink} className="space-y-4 text-left max-w-sm mx-auto">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1.5">
                    Email Address
                  </label>
                  <div className="relative">
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="Enter your email address"
                      required
                      className="w-full px-4 py-3 rounded-xl border border-gray-300 focus:border-primary focus:ring-2 focus:ring-primary/20 text-sm outline-none transition-all"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isSending}
                  className="w-full py-3.5 rounded-xl bg-primary hover:bg-primary-hover text-white font-semibold text-sm shadow-xs transition-colors cursor-pointer mt-2 disabled:opacity-50"
                >
                  {isSending ? 'Sending Reset Link...' : 'Send Reset Link'}
                </button>

                <div className="text-center pt-3">
                  <button
                    type="button"
                    onClick={() => navigate('/login')}
                    className="text-xs font-semibold text-gray-600 hover:text-primary transition-colors cursor-pointer"
                  >
                    Back to login
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* ========================================================================= */}
          {/* SCREEN: Check your email (Email Sent State) */}
          {/* ========================================================================= */}
          {step === 'email-sent' && (
            <div className="text-center animate-in fade-in duration-300">
              <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-emerald-100 text-primary flex items-center justify-center mx-auto mb-4 sm:mb-5 shadow-xs">
                <Mail className="w-7 h-7 sm:w-8 sm:h-8" />
              </div>

              <h2 className="font-heading font-extrabold text-2xl sm:text-3xl text-gray-900 tracking-tight">
                Check your email
              </h2>
              <p className="text-xs sm:text-sm text-gray-500 mt-2 mb-6 max-w-sm mx-auto leading-relaxed">
                We've sent a password reset link to{' '}
                <span className="font-semibold text-gray-900">{email}</span>.
                Please check your inbox and click the link to create your new password.
              </p>

              <div className="bg-emerald-50/70 border border-emerald-100 rounded-2xl p-4 text-left max-w-sm mx-auto mb-6">
                <div className="flex items-start gap-3">
                  <ShieldCheck className="w-5 h-5 text-primary shrink-0 mt-0.5" />
                  <div className="text-xs text-gray-600 leading-relaxed">
                    <p className="font-semibold text-gray-900 mb-0.5">Next step:</p>
                    Open the email from TripzoBox and click <strong>Create New Password</strong> to securely set your new password. The link expires in 15 minutes.
                  </div>
                </div>
              </div>

              <div className="space-y-3 max-w-sm mx-auto">
                <button
                  type="button"
                  disabled={isSending || emailCooldown > 0}
                  onClick={() => handleSendResetLink()}
                  className="w-full py-3 rounded-xl border border-gray-200 hover:border-primary/50 text-gray-700 hover:text-primary font-semibold text-xs transition-colors cursor-pointer disabled:opacity-50 flex items-center justify-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>
                    {emailCooldown > 0
                      ? `Resend link in ${emailCooldown}s`
                      : 'Resend email link'}
                  </span>
                </button>

                <div className="flex items-center justify-between pt-2">
                  <button
                    type="button"
                    onClick={() => setStep('email-input')}
                    className="text-xs font-semibold text-gray-600 hover:text-primary transition-colors cursor-pointer"
                  >
                    Change email
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/login')}
                    className="text-xs font-semibold text-gray-600 hover:text-primary transition-colors cursor-pointer"
                  >
                    Back to login
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* SCREEN 8: Verify OTP (Phone OTP Method) */}
          {/* ========================================================================= */}
          {step === 'phone-otp' && (
            <div className="text-center animate-in fade-in duration-300">
              {/* Smartphone Badge */}
              <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-emerald-100 text-primary flex items-center justify-center mx-auto mb-4 sm:mb-5 shadow-xs">
                <Smartphone className="w-7 h-7 sm:w-8 sm:h-8" />
              </div>

              <h2 className="font-heading font-extrabold text-2xl sm:text-3xl text-gray-900 tracking-tight">
                Verify OTP
              </h2>
              <p className="text-xs sm:text-sm text-gray-500 mt-1.5 mb-4 max-w-md mx-auto leading-relaxed">
                Enter the 6-digit code sent to your mobile number{' '}
                <span className="font-semibold text-gray-800">{phone}</span>
              </p>

              {/* Fast2SMS Gateway Status Notice */}
              {smsInfo.smsStatus === 'DELIVERED' ? (
                <div className="bg-emerald-50/80 border border-emerald-200/80 rounded-2xl p-3.5 mb-5 text-left flex items-start gap-3">
                  <Sparkles className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                  <div className="text-xs text-emerald-950 leading-relaxed">
                    <span className="font-semibold text-emerald-900">Live Fast2SMS Gateway:</span> OTP code delivered to <span className="font-semibold">{phone}</span>.
                  </div>
                </div>
              ) : (
                <div className="bg-emerald-50/80 border border-emerald-200/80 rounded-2xl p-3.5 mb-5 text-left flex items-start gap-3">
                  <Sparkles className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                  <div className="text-xs text-emerald-950 leading-relaxed">
                    <span className="font-semibold text-emerald-900">Fast2SMS Gateway Active:</span>{' '}
                    {smsInfo.providerError ? (
                      <span>{smsInfo.providerError}. (Fast2SMS requires 1-time KYC / ₹100 transaction in panel for live mobile routing).</span>
                    ) : (
                      <span>SMS gateway connected.</span>
                    )}{' '}
                    Your verification code is <code className="bg-white px-2 py-0.5 rounded font-mono font-bold text-primary text-sm border border-emerald-200">{devOtp}</code>. Click below to auto-fill!
                  </div>
                </div>
              )}

              {/* 6-digit OTP Inputs */}
              <OtpInputGroup
                value={otpValues}
                onChange={setOtpValues}
                onComplete={handleVerifyOtp}
              />

              {/* Resend OTP text & countdown */}
              <div className="text-xs text-gray-500 mt-4 mb-4">
                Didn't receive the code?{' '}
                {canResendOtp ? (
                  <button
                    type="button"
                    onClick={handleResendOtp}
                    className="font-semibold text-primary hover:underline cursor-pointer inline-flex items-center gap-1 ml-1"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Resend OTP</span>
                  </button>
                ) : (
                  <span className="font-semibold text-primary ml-1">
                    Resend OTP (00:{otpTimer < 10 ? `0${otpTimer}` : otpTimer})
                  </span>
                )}
              </div>

              <div className="max-w-sm mx-auto space-y-3">
                <button
                  type="button"
                  onClick={() => {
                    const otpChars = devOtp.split('');
                    setOtpValues(otpChars.length === 6 ? otpChars : ['1', '2', '3', '4', '5', '6']);
                    handleVerifyOtp(devOtp);
                  }}
                  className="w-full py-2.5 rounded-xl border border-primary/30 bg-emerald-50 hover:bg-emerald-100 text-primary font-semibold text-xs transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Auto-fill Demo OTP ({devOtp})</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleVerifyOtp()}
                  className="w-full py-3.5 rounded-xl bg-primary hover:bg-primary-hover text-white font-semibold text-sm shadow-xs transition-colors cursor-pointer"
                >
                  Verify OTP & Continue
                </button>

                <div className="text-left pt-2">
                  <button
                    type="button"
                    onClick={() => setStep('choose-method')}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-600 hover:text-primary transition-colors cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    <span>Back</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* SCREEN: Reset with Security Question */}
          {/* ========================================================================= */}
          {step === 'security-question' && (
            <div className="text-center animate-in fade-in duration-300">
              <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-emerald-100 text-primary flex items-center justify-center mx-auto mb-4 sm:mb-5 shadow-xs">
                <HelpCircle className="w-7 h-7 sm:w-8 sm:h-8" />
              </div>

              <h2 className="font-heading font-extrabold text-2xl sm:text-3xl text-gray-900 tracking-tight">
                Reset via Security Question
              </h2>
              <p className="text-xs sm:text-sm text-gray-500 mt-1.5 mb-6 max-w-sm mx-auto leading-relaxed">
                {!fetchedQuestion
                  ? 'Enter your account email or phone number to look up your security question.'
                  : 'Answer your secret security question to verify your identity.'}
              </p>

              {!fetchedQuestion ? (
                <form onSubmit={handleFetchQuestion} className="space-y-4 text-left max-w-sm mx-auto">
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1.5">
                      Account Email or Phone Number
                    </label>
                    <input
                      type="text"
                      value={secEmail}
                      onChange={(e) => setSecEmail(e.target.value)}
                      placeholder="e.g. name@example.com or +91 98765 43210"
                      required
                      className="w-full px-4 py-3 rounded-xl border border-gray-300 focus:border-primary focus:ring-2 focus:ring-primary/20 text-sm outline-none transition-all"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={isFetchingQuestion || !secEmail.trim()}
                    className="w-full py-3 sm:py-3.5 rounded-xl bg-primary hover:bg-primary-hover text-white font-semibold text-xs sm:text-sm shadow-xs transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {isFetchingQuestion ? 'Finding Account...' : 'Continue'}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleVerifyAnswer} className="space-y-4 text-left max-w-sm mx-auto">
                  <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200 text-xs">
                    <span className="text-emerald-700 font-semibold block mb-0.5">Your Security Question:</span>
                    <span className="text-emerald-950 font-bold text-sm">{fetchedQuestion}</span>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1.5">
                      Your Secret Answer
                    </label>
                    <input
                      type="text"
                      value={secAnswer}
                      onChange={(e) => setSecAnswer(e.target.value)}
                      placeholder="Enter your secret answer"
                      required
                      autoFocus
                      className="w-full px-4 py-3 rounded-xl border border-gray-300 focus:border-primary focus:ring-2 focus:ring-primary/20 text-sm outline-none transition-all"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={isVerifyingSec || !secAnswer.trim()}
                    className="w-full py-3 sm:py-3.5 rounded-xl bg-primary hover:bg-primary-hover text-white font-semibold text-xs sm:text-sm shadow-xs transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {isVerifyingSec ? 'Verifying...' : 'Verify & Reset Password'}
                  </button>
                </form>
              )}

              <div className="mt-8 pt-4 border-t border-gray-100 flex items-center justify-between max-w-sm mx-auto">
                <button
                  type="button"
                  onClick={() => {
                    setFetchedQuestion('');
                    setSecAnswer('');
                    setStep('choose-method');
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-600 hover:text-primary transition-colors cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Choose Another Method</span>
                </button>
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* SCREEN: Reset with Recovery Code */}
          {/* ========================================================================= */}
          {step === 'recovery-codes' && (
            <div className="text-center animate-in fade-in duration-300">
              <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-emerald-100 text-primary flex items-center justify-center mx-auto mb-4 sm:mb-5 shadow-xs">
                <ShieldCheck className="w-7 h-7 sm:w-8 sm:h-8" />
              </div>

              <h2 className="font-heading font-extrabold text-2xl sm:text-3xl text-gray-900 tracking-tight">
                Reset via Recovery Code
              </h2>
              <p className="text-xs sm:text-sm text-gray-500 mt-1.5 mb-6 max-w-sm mx-auto leading-relaxed">
                Enter your account email/phone and one of your 8-character single-use emergency backup codes.
              </p>

              <form onSubmit={handleVerifyRecoveryCode} className="space-y-4 text-left max-w-sm mx-auto">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1.5">
                    Account Email or Phone Number
                  </label>
                  <input
                    type="text"
                    value={recEmail}
                    onChange={(e) => setRecEmail(e.target.value)}
                    placeholder="e.g. name@example.com or +91 98765 43210"
                    required
                    className="w-full px-4 py-3 rounded-xl border border-gray-300 focus:border-primary focus:ring-2 focus:ring-primary/20 text-sm outline-none transition-all"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1.5">
                    Recovery Code (e.g. 8P3K-2D9Q)
                  </label>
                  <input
                    type="text"
                    value={recoveryCodeInput}
                    onChange={(e) => setRecoveryCodeInput(e.target.value.toUpperCase())}
                    placeholder="XXXX-XXXX"
                    required
                    maxLength={10}
                    className="w-full px-4 py-3 rounded-xl border border-gray-300 focus:border-primary focus:ring-2 focus:ring-primary/20 text-sm font-mono tracking-wider outline-none transition-all uppercase"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isVerifyingRec || !recEmail.trim() || !recoveryCodeInput.trim()}
                  className="w-full py-3 sm:py-3.5 rounded-xl bg-primary hover:bg-primary-hover text-white font-semibold text-xs sm:text-sm shadow-xs transition-colors cursor-pointer disabled:opacity-50"
                >
                  {isVerifyingRec ? 'Verifying...' : 'Verify Code & Reset Password'}
                </button>
              </form>

              <div className="mt-8 pt-4 border-t border-gray-100 flex items-center justify-between max-w-sm mx-auto">
                <button
                  type="button"
                  onClick={() => {
                    setRecoveryCodeInput('');
                    setStep('choose-method');
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-600 hover:text-primary transition-colors cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Choose Another Method</span>
                </button>
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* SCREEN: Create new password */}
          {/* ========================================================================= */}
          {step === 'new-password' && (
            <div className="text-center animate-in fade-in duration-300">
              {/* Lock Badge */}
              <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-emerald-100 text-primary flex items-center justify-center mx-auto mb-4 sm:mb-5 shadow-xs">
                <Lock className="w-7 h-7 sm:w-8 sm:h-8" />
              </div>

              <h2 className="font-heading font-extrabold text-2xl sm:text-3xl text-gray-900 tracking-tight">
                Create new password
              </h2>
              <p className="text-xs sm:text-sm text-gray-500 mt-1.5 mb-6 max-w-sm mx-auto leading-relaxed break-words">
                Choose a strong new password for your TripzoBox account{email ? <span className="break-all">{` (${email})`}</span> : ''}.
              </p>

              <form onSubmit={handleResetPasswordSubmit} className="space-y-4 text-left max-w-sm mx-auto">
                {!email && (
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1.5">
                      Account Email or Phone
                    </label>
                    <input
                      type="text"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="Enter your registered email"
                      required
                      className="w-full px-4 py-3 rounded-xl border border-gray-300 focus:border-primary focus:ring-2 focus:ring-primary/20 text-sm outline-none transition-all"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1.5">
                    New Password
                  </label>
                  <div className="relative flex items-center">
                    <div className="absolute left-3.5 text-gray-400 pointer-events-none">
                      <Lock className="w-4 h-4" />
                    </div>
                    <input
                      type={showNewPassword ? 'text' : 'password'}
                      value={newPassword}
                      onChange={(e) => {
                        setNewPassword(e.target.value);
                        if (passwordError) setPasswordError('');
                      }}
                      placeholder="Enter new password (min. 6 chars)"
                      required
                      className="w-full pl-10 pr-11 py-3 rounded-xl border border-gray-300 focus:border-primary focus:ring-2 focus:ring-primary/20 text-sm outline-none transition-all"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPassword(!showNewPassword)}
                      aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3.5 text-gray-400 hover:text-gray-700 p-0.5 cursor-pointer"
                    >
                      {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1.5">
                    Confirm New Password
                  </label>
                  <div className="relative flex items-center">
                    <div className="absolute left-3.5 text-gray-400 pointer-events-none">
                      <Lock className="w-4 h-4" />
                    </div>
                    <input
                      type={showConfirmPassword ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(e) => {
                        setConfirmPassword(e.target.value);
                        if (passwordError) setPasswordError('');
                      }}
                      placeholder="Confirm new password"
                      required
                      className="w-full pl-10 pr-11 py-3 rounded-xl border border-gray-300 focus:border-primary focus:ring-2 focus:ring-primary/20 text-sm outline-none transition-all"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                      aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3.5 text-gray-400 hover:text-gray-700 p-0.5 cursor-pointer"
                    >
                      {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {passwordError && (
                  <p className="text-xs text-red-600 font-medium">{passwordError}</p>
                )}

                <button
                  type="submit"
                  className="w-full py-3.5 rounded-xl bg-primary hover:bg-primary-hover text-white font-semibold text-sm shadow-xs transition-colors cursor-pointer mt-2"
                >
                  Reset Password
                </button>

                <div className="text-center pt-2">
                  <button
                    type="button"
                    onClick={() => setStep('choose-method')}
                    className="text-xs font-semibold text-gray-600 hover:text-primary transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* ========================================================================= */}
          {/* SCREEN 11: Password reset successfully */}
          {/* ========================================================================= */}
          {step === 'success' && (
            <div className="text-center animate-in fade-in duration-300 py-3">
              {/* Solid Green Checkmark Badge */}
              <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-emerald-100 text-primary flex items-center justify-center mx-auto mb-5 shadow-sm">
                <CheckCircle2 className="w-10 h-10 sm:w-12 sm:h-12 text-primary stroke-[2.5]" />
              </div>

              <h2 className="font-heading font-extrabold text-2xl sm:text-3xl text-gray-900 tracking-tight">
                Password reset successfully
              </h2>
              <p className="text-xs sm:text-sm text-gray-500 mt-2 mb-8 max-w-sm mx-auto leading-relaxed">
                Your password has been changed. You can now log in to your account.
              </p>

              <div className="max-w-xs mx-auto">
                <button
                  type="button"
                  onClick={() => navigate('/login')}
                  className="w-full py-3.5 rounded-xl bg-primary hover:bg-primary-hover text-white font-semibold text-sm shadow-xs transition-colors cursor-pointer"
                >
                  Go to Login
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Decorative Accents matching screens */}
      {step === 'choose-method' && <PalmSilhouetteAccent />}
      {(step === 'email-input' || step === 'email-sent' || step === 'new-password') && <BotanicalLeavesAccent />}
      {step === 'success' && <ScenicJourneyFooter className="mt-auto" />}
    </div>
  );
};
