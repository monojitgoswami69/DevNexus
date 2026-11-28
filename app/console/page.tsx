'use client';

import { Sparkles } from 'lucide-react';
import { useConsoleModel } from '@/app/console/_hooks/useConsoleModel';
import { ConsoleToast } from '@/app/console/_components/ConsoleToast';
import { ConsoleHeader } from '@/app/console/_components/ConsoleHeader';
import { SignedOut } from '@/app/console/_components/SignedOut';
import { Dashboard } from '@/app/console/_components/Dashboard';
import { SharingDialog } from '@/app/console/_components/SharingDialog';
import { ActionDialog } from '@/app/console/_components/ActionDialog';
import { CreateIndexDialog } from '@/app/console/_components/CreateIndexDialog';
import { JoinIndexDialog } from '@/app/console/_components/JoinIndexDialog';
import { RepositoryPicker } from '@/app/console/_components/RepositoryPicker';

export type { RepoItem } from './types';

export default function ConsolePage() {
  const model = useConsoleModel();
  const { mounted, showLoader, isLoggedIn } = model;
  if (!mounted) {
    if (!showLoader) {
      return <div className="h-screen w-screen bg-[#ECEFF4] dark:bg-[#2E3440]" />;
    }

    return (
      <div className="h-screen w-screen bg-[#ECEFF4] dark:bg-[#2E3440] flex items-center justify-center font-mono">
        <div className="flex items-center gap-3 border-3 border-black p-4 bg-[#FFE600] shadow-neo text-black font-extrabold uppercase rounded-2xl">
          <Sparkles className="w-5 h-5 animate-spin" />
          Loading DevAtlas Console...
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen w-screen overflow-hidden bg-[#ECEFF4] dark:bg-[#2E3440] text-[#2E3440] dark:text-[#ECEFF4] font-mono selection:bg-[#B48EAD] selection:text-white transition-colors duration-150 relative flex flex-col">

      <ConsoleToast {...model} />
      <ConsoleHeader />
      {/* ------------------- MAIN SCROLL CONTAINER (STARTS BELOW HEADER) ------------------- */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden bg-grid-pattern scroll-smooth flex flex-col">
      {!isLoggedIn ? <SignedOut {...model} /> : <Dashboard {...model} />}
      <SharingDialog {...model} />
      <ActionDialog {...model} />
      <CreateIndexDialog {...model} />
      <JoinIndexDialog {...model} />
      <RepositoryPicker {...model} />
      </div>
    </div>
  );
}
