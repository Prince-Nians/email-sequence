import type { Metadata } from 'next';
import { ForgotPasswordForm } from '@/features/auth/forms';

export const metadata: Metadata = { title: 'Forgot password' };

export default function ForgotPasswordPage() {
  return (
    <div className="rise">
      <h1 className="font-display t-h4">Reset your password</h1>
      <p className="mb-8 mt-2 text-ink-2">Enter your email and we will send you a link to choose a new password.</p>
      <ForgotPasswordForm />
    </div>
  );
}
