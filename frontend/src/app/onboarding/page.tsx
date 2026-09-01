'use client';

import DashboardLayout from '@/components/shared/DashboardLayout';
import OnboardingWizard from '@/components/shared/OnboardingWizard';
import { useAuth } from '@/lib/auth';

export default function OnboardingPage() {
  const { refreshUser } = useAuth();

  return (
    <DashboardLayout>
      <OnboardingWizard onComplete={() => refreshUser()} />
    </DashboardLayout>
  );
}
