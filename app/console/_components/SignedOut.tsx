import Link from 'next/link';
import { motion } from 'framer-motion';
import { Terminal, Loader2, Share2, Layers } from 'lucide-react';
import { EmailSignIn } from './EmailSignIn';
import type { ConsoleModel } from '@/app/console/_hooks/useConsoleModel';

export function SignedOut({ isLocalInstance, isAuthLoading, hasGithubSignIn, handleSignIn }: Pick<ConsoleModel, 'isLocalInstance' | 'isAuthLoading' | 'hasGithubSignIn' | 'handleSignIn'>) {
  return (<>

          <main className="max-w-4xl w-full mx-auto px-4 sm:px-8 py-12 min-h-full flex flex-col items-center justify-center text-center space-y-8 my-auto">
          <motion.div
            initial={{ scale: 0.96, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ duration: 0.4 }}
            className="w-full flex flex-col items-center text-center space-y-6"
          >

            <div className="space-y-3">
              <h1 className="text-3xl sm:text-5xl font-black uppercase tracking-tight">
                DevAtlas Console
              </h1>
              <p className="text-sm sm:text-base text-[#4C566A] dark:text-[#D8DEE9] font-bold max-w-xl mx-auto leading-relaxed">
                Sign in to analyze codebases, view live dependency AST metrics, monitor indexing status, and manage custom share access codes.
              </p>
            </div>

            {/* Authentication Action Buttons */}
            <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-4 max-w-2xl w-full">
              {isLocalInstance ? (
                <div className="w-full sm:w-auto bg-[#FFE600] text-black border-3 border-black px-6 sm:px-7 py-3.5 sm:py-4 text-sm font-black uppercase shadow-neo rounded-2xl flex items-center justify-center gap-2.5">
                  <Loader2 className={isAuthLoading ? 'w-5 h-5 animate-spin' : 'w-5 h-5'} />
                  <span>{isAuthLoading ? 'Starting local instance…' : 'Local instance — no sign-in required'}</span>
                </div>
              ) : hasGithubSignIn ? (
              <button
                onClick={() => handleSignIn()}
                disabled={isAuthLoading}
                className="w-full sm:w-auto bg-[#E5E9F0] dark:bg-[#3B4252] text-black dark:text-white border-3 border-black px-6 sm:px-7 py-3.5 sm:py-4 text-sm font-black uppercase shadow-neo hover:translate-x-[2px] hover:translate-y-[2px] hover:shadow-neo-sm active:translate-x-[4px] active:translate-y-[4px] active:shadow-none transition-all rounded-2xl flex items-center justify-center gap-2.5 whitespace-nowrap cursor-pointer"
              >
                {isAuthLoading ? (
                  <Loader2 className="w-5 h-5 animate-spin text-black dark:text-white" />
                ) : (
                  <svg className="w-5 h-5 fill-current shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path fillRule="evenodd" clipRule="evenodd" d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z" />
                  </svg>
                )}
                <span className="whitespace-nowrap">{isAuthLoading ? 'Authenticating...' : 'Sign in with GitHub'}</span>
              </button>
              ) : null}
            </div>
            {!isLocalInstance && !isAuthLoading && <EmailSignIn />}

            {/* Feature Highlights Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-left pt-8 w-full">
              <div className="bg-[#E5E9F0] dark:bg-[#3B4252] border-3 border-black p-5 shadow-neo-sm rounded-2xl space-y-1.5">
                <div className="font-extrabold text-xs uppercase text-[#7C3AED] dark:text-[#00E5FF] flex items-center gap-1.5">
                  <Terminal className="w-4 h-4" /> Repo Analysis
                </div>
                <p className="text-xs text-[#4C566A] dark:text-[#D8DEE9] font-semibold leading-relaxed">
                  Extract AST function calls, API routes, and SQL database schemas.
                </p>
              </div>

              <div className="bg-[#E5E9F0] dark:bg-[#3B4252] border-3 border-black p-5 shadow-neo-sm rounded-2xl space-y-1.5">
                <div className="font-extrabold text-xs uppercase text-[#4D7C0F] dark:text-[#84CC16] flex items-center gap-1.5">
                  <Share2 className="w-4 h-4" /> Share Codes
                </div>
                <p className="text-xs text-[#4C566A] dark:text-[#D8DEE9] font-semibold leading-relaxed">
                  Generate 6-character access codes for private workspace sharing.
                </p>
              </div>

              <div className="bg-[#E5E9F0] dark:bg-[#3B4252] border-3 border-black p-5 shadow-neo-sm rounded-2xl space-y-1.5">
                <div className="font-extrabold text-xs uppercase text-black dark:text-[#FFE600] flex items-center gap-1.5">
                  <Layers className="w-4 h-4" /> Live Explorer
                </div>
                <p className="text-xs text-[#4C566A] dark:text-[#D8DEE9] font-semibold leading-relaxed">
                  Launch full interactive graph workspaces with AI chat traversal.
                </p>
              </div>
            </div>
          </motion.div>

          <div className="text-xs font-bold uppercase text-[#4C566A] dark:text-[#D8DEE9] pt-2">
            Want to demo without signing in? <Link href="/explorer" className="underline hover:text-[#7C3AED] dark:hover:text-[#00E5FF]">Launch live demo →</Link>
          </div>
        </main>
</>);
}
