'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import { 
  ArrowRight, 
  Sparkles, 
  CheckCircle2, 
  AlertTriangle,
  ArrowDown
} from 'lucide-react';
import { CoolThemeToggle } from '@/components/ui/cool-theme-toggle';

export default function DevAtlasLandingPage() {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const handleScrollToSection = (e: React.MouseEvent<HTMLAnchorElement>, id: string) => {
    e.preventDefault();
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  if (!mounted) {
    return (
      <div className="min-h-screen bg-[#ECEFF4] dark:bg-[#2E3440] flex items-center justify-center font-mono">
        <div className="flex items-center gap-3 border-3 border-black p-4 bg-[#EBCB8B] shadow-neo text-black font-extrabold uppercase rounded-2xl">
          <Sparkles className="w-5 h-5 animate-spin" />
          Loading DevAtlas AI...
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-[#ECEFF4] dark:bg-[#2E3440] text-[#2E3440] dark:text-[#ECEFF4] font-mono selection:bg-[#B48EAD] selection:text-white transition-colors duration-150 relative">
      
      {/* ------------------- STICKY NAVBAR ------------------- */}
      <header className="w-full shrink-0 z-50 bg-[#ECEFF4]/90 dark:bg-[#2E3440]/90 backdrop-blur-md border-b-3 border-black px-4 sm:px-5 py-3 flex items-center justify-between relative">
        <Link href="/" className="flex items-center gap-2.5 group z-10">
          <img src="/devgraph.png" alt="DevAtlas Logo" className="w-8 h-8 object-contain group-hover:scale-105 transition-transform" />
          <span className="font-black text-lg tracking-tight uppercase">
            DEVATLAS
          </span>
        </Link>

        <nav className="hidden md:flex items-center gap-6 text-xs font-bold uppercase tracking-wide absolute left-1/2 -translate-x-1/2">
          <a href="#problem" onClick={(e) => handleScrollToSection(e, 'problem')} className="hover:underline hover:text-[#7C3AED] transition-colors">The Problem</a>
          <a href="#differentiator" onClick={(e) => handleScrollToSection(e, 'differentiator')} className="hover:underline hover:text-[#7C3AED] transition-colors">Differentiator</a>
          <a href="#how-it-works" onClick={(e) => handleScrollToSection(e, 'how-it-works')} className="hover:underline hover:text-[#7C3AED] transition-colors">How It Works</a>
          <a href="#features" onClick={(e) => handleScrollToSection(e, 'features')} className="hover:underline hover:text-[#7C3AED] transition-colors">Features</a>
          <a href="#tech-stack" onClick={(e) => handleScrollToSection(e, 'tech-stack')} className="hover:underline hover:text-[#7C3AED] transition-colors">Stack</a>
        </nav>

        <div className="flex items-center gap-3 z-10">
          <CoolThemeToggle size="md" />
        </div>
      </header>

      {/* ------------------- MAIN SCROLL CONTAINER (STARTS BELOW HEADER) ------------------- */}
      <main className="flex-1 overflow-y-auto overflow-x-hidden bg-grid-pattern scroll-smooth">

      {/* ------------------- SECTION 1: HERO ------------------- */}
      <section id="hero" className="px-4 sm:px-8 pt-10 sm:pt-12 pb-10 sm:pb-12 max-w-6xl mx-auto flex flex-col items-center text-center">


        {/* Headline */}
        <motion.h1 
          initial={{ opacity: 0, y: 15 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.1 }}
          className="text-3xl sm:text-5xl lg:text-6xl font-black uppercase tracking-tight max-w-4xl leading-[1.1] mb-6"
        >
          Your codebase, <span className="bg-[#FFE600] text-black px-3 py-1 border-2 border-black shadow-neo inline-block my-1 rounded-2xl">finally explainable.</span>
        </motion.h1>

        {/* Subheadline */}
        <motion.p 
          initial={{ opacity: 0, y: 15 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.2 }}
          className="text-sm sm:text-base text-[#4C566A] dark:text-[#D8DEE9] max-w-2xl font-semibold leading-relaxed mb-8"
        >
          Map a Python, JavaScript or TypeScript repository. Follow a route to its handler, inspect what it calls, and ask how a change could affect its callers.
        </motion.p>

        {/* CTAs */}
        <motion.div 
          initial={{ opacity: 0, y: 15 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.3 }}
          className="flex flex-wrap items-center justify-center gap-4 mb-0"
        >
          <Link
            href="/console"
            className="bg-[#FFE600] text-[#000000] border-3 border-black px-7 py-3.5 text-sm font-black uppercase shadow-neo-lg hover:translate-x-[2px] hover:translate-y-[2px] hover:shadow-neo active:translate-x-[4px] active:translate-y-[4px] active:shadow-none transition-all flex items-center gap-2.5 rounded-2xl"
          >
            <span>Visit the Console</span>
            <ArrowRight className="w-5 h-5 stroke-[3]" />
          </Link>

          <a
            href="#how-it-works"
            onClick={(e) => handleScrollToSection(e, 'how-it-works')}
            className="bg-[#E5E9F0] dark:bg-[#3B4252] text-black dark:text-white border-3 border-black px-6 py-3.5 text-sm font-bold uppercase shadow-neo-lg hover:translate-x-[2px] hover:translate-y-[2px] hover:shadow-neo active:translate-x-[4px] active:translate-y-[4px] active:shadow-none transition-all flex items-center gap-2 rounded-2xl"
          >
            <span>How it works</span>
            <ArrowDown className="w-4 h-4 stroke-[2.5]" />
          </a>
        </motion.div>
      </section>

      {/* ------------------- SECTION 2: THE PROBLEM ------------------- */}
      <section id="problem" className="px-4 sm:px-8 py-10 sm:py-12 bg-[#D8DEE9] dark:bg-[#3B4252] border-y-3 border-black">
        <div className="max-w-4xl mx-auto">

          <div className="bg-[#ECEFF4] dark:bg-[#2E3440] border-3 border-black p-6 sm:p-8 shadow-neo-lg rounded-3xl">
            <h2 className="text-lg sm:text-2xl font-black uppercase leading-relaxed text-[#2E3440] dark:text-[#ECEFF4]">
              Understanding unfamiliar code, tracing what a change might break, and figuring out why something was built a certain way still take hours of manual digging through files and git blame. AI coding assistants can write code. Most can't explain how your system actually fits together.
            </h2>
          </div>
        </div>
      </section>

      {/* ------------------- SECTION 3: THE DIFFERENTIATOR ------------------- */}
      <section id="differentiator" className="px-4 sm:px-8 py-10 sm:py-12 max-w-6xl mx-auto">
        <div className="text-center mb-12">

          <h2 className="text-2xl sm:text-4xl font-black uppercase tracking-tight max-w-3xl mx-auto">
            Not a chatbot that read your code.
            <br />
            <span className="underline decoration-[#7C3AED] decoration-4">A graph that knows it.</span>
          </h2>
          <p className="text-sm sm:text-base text-[#4C566A] dark:text-[#D8DEE9] max-w-3xl mx-auto mt-4 font-semibold leading-relaxed">
            Most AI coding tools use semantic search — they guess which code looks related to your question. DevAtlas AI is different: it builds a real dependency graph from your code's actual call structure, API contracts, and database access. When you ask "what breaks if I change this," the answer comes from traversing real edges, not a similarity score.
          </p>
        </div>

        {/* Side-by-Side Comparison Graphic */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8 items-stretch">
          {/* Left Card: Semantic Search */}
          <div className="bg-[#E5E9F0] dark:bg-[#3B4252] border-3 border-black p-6 shadow-neo-lg flex flex-col justify-between relative opacity-85 rounded-3xl">
            <div>
              <div className="flex items-center justify-between pb-4 mb-4 border-b-2 border-black">
                <span className="text-xs font-extrabold uppercase bg-[#BF616A] text-white px-2.5 py-0.5 border border-black rounded-lg">
                  Traditional Semantic Search
                </span>
                <span className="text-xs font-mono font-bold text-[#BF616A] flex items-center gap-1">
                  <AlertTriangle className="w-3.5 h-3.5" /> Similarity Score: 0.78
                </span>
              </div>
              <h3 className="font-extrabold text-lg uppercase mb-3">"Probably Related"</h3>
              <p className="text-xs text-[#4C566A] dark:text-[#D8DEE9] mb-4">
                Vector embeddings match text keywords like "token" or "session", returning partial file chunks without call context.
              </p>
              <div className="space-y-2 font-mono text-xs">
                <div className="bg-black/10 dark:bg-black/30 p-2.5 border border-black text-[#BF616A] flex items-start justify-between rounded-xl">
                  <span>? authHelper.ts (matches keyword)</span>
                  <span className="text-[10px] uppercase font-bold bg-[#BF616A]/20 px-1.5 py-0.5 rounded">Guess</span>
                </div>
                <div className="bg-black/10 dark:bg-black/30 p-2.5 border border-black text-[#BF616A] flex items-start justify-between rounded-xl">
                  <span>? tokenTypes.ts (matches keyword)</span>
                  <span className="text-[10px] uppercase font-bold bg-[#BF616A]/20 px-1.5 py-0.5 rounded">Guess</span>
                </div>
                <div className="bg-black/10 dark:bg-black/30 p-2.5 border border-black text-gray-500 line-through rounded-xl">
                  Missed: Actual DB mutation call in paymentWorker.ts
                </div>
              </div>
            </div>
            <div className="mt-6 pt-3 border-t border-black/20 text-[11px] font-bold text-[#BF616A] uppercase flex items-center gap-1">
              Result: High hallucination rate on impact analysis
            </div>
          </div>

          {/* Right Card: DevAtlas AI */}
          <div className="bg-[#FFE600] text-black border-3 border-black p-6 shadow-neo-lg flex flex-col justify-between relative transform md:-translate-y-2 rounded-3xl">
            <div>
              <div className="flex items-center justify-between pb-4 mb-4 border-b-2 border-black">
                <span className="text-xs font-extrabold uppercase bg-black text-white px-2.5 py-0.5 rounded-lg">
                  DevAtlas AI Knowledge Graph
                </span>
                <span className="text-xs font-mono font-black text-black flex items-center gap-1">
                  <CheckCircle2 className="w-4 h-4 text-black" /> 100% Edge Traversal
                </span>
              </div>
              <h3 className="font-black text-lg uppercase mb-3">"Exact Call Chain"</h3>
              <p className="text-xs text-black/80 font-bold mb-4">
                Static AST analysis traverses actual function invocations, API routing declarations, and SQL table queries.
              </p>
              <div className="space-y-2 font-mono text-xs">
                <div className="bg-white border-2 border-black p-2.5 text-black font-extrabold flex items-center justify-between shadow-neo-sm rounded-xl">
                  <span>✓ srv-1: auth-service</span>
                  <span className="text-[10px] bg-[#7C3AED] text-white px-2 py-0.5 rounded-md">SERVICE</span>
                </div>
                <div className="bg-white border-2 border-black p-2.5 text-black font-extrabold flex items-center justify-between shadow-neo-sm pl-6 rounded-xl">
                  <span>↳ fn-2: validateJWT()</span>
                  <span className="text-[10px] bg-[#00E5FF] text-black px-2 py-0.5 rounded-md">FUNCTION</span>
                </div>
                <div className="bg-white border-2 border-black p-2.5 text-black font-extrabold flex items-center justify-between shadow-neo-sm pl-10 rounded-xl">
                  <span>↳ db-1: users_sessions</span>
                  <span className="text-[10px] bg-[#4D7C0F] text-white px-2 py-0.5 rounded-md">DB TABLE</span>
                </div>
              </div>
            </div>
            <div className="mt-6 pt-3 border-t-2 border-black text-xs font-black uppercase flex items-center gap-1.5">
              Result: Exactly 3 functions, 2 endpoints, 1 table identified with certainty
            </div>
          </div>
        </div>
      </section>

      <section id="how-it-works" className="px-4 sm:px-8 py-10 sm:py-12 bg-[#E5E9F0] dark:bg-[#3B4252] border-y-3 border-black">
        <div className="max-w-6xl mx-auto">
          <div className="text-center mb-8">
            <h2 className="text-2xl sm:text-4xl font-black uppercase tracking-tight">How It Works</h2>
            <p className="text-xs sm:text-sm text-[#4C566A] dark:text-[#D8DEE9] font-bold max-w-xl mx-auto mt-2">
              From a GitHub repository to a graph you can explore.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 relative">
            {/* Step 1: Parse */}
            <div className="bg-[#ECEFF4] dark:bg-[#2E3440] border-3 border-black p-6 shadow-neo-lg flex flex-col justify-between rounded-3xl relative">
              <div>
                <div className="flex items-center gap-3 mb-4">
                  <span className="w-8 h-8 bg-[#FFE600] text-black border-2 border-black flex items-center justify-center font-black text-sm shadow-neo-sm rounded-xl shrink-0">
                    01
                  </span>
                  <h3 className="text-lg font-black uppercase">
                    Parse
                  </h3>
                </div>
                <p className="text-xs text-[#4C566A] dark:text-[#D8DEE9] font-semibold leading-relaxed mb-5">
                  Tree-sitter parses Python, JavaScript and TypeScript to extract functions, classes, routes and their relationships.
                </p>
              </div>

              {/* Golden Yellow Hue Snippet Box */}
              <div className="bg-[#FFE600]/25 dark:bg-[#EBCB8B]/20 border-2 border-black p-3.5 rounded-2xl font-mono text-[11px] space-y-1.5 shadow-neo-sm">
                <div className="text-[#2E3440] dark:text-[#ECEFF4] font-extrabold flex items-center gap-1.5">
                  <span className="text-[#BF616A] dark:text-[#FF3366] font-black">$</span> devgraph analyze "$PWD"
                </div>
                <div className="text-[#7C3AED] dark:text-[#FFE600] font-extrabold text-[10px]">
                  ✓ 48 Functions • 16 Routes • 8 Tables
                </div>
              </div>
            </div>

            {/* Step 2: Connect */}
            <div className="bg-[#ECEFF4] dark:bg-[#2E3440] border-3 border-black p-6 shadow-neo-lg flex flex-col justify-between rounded-3xl relative">
              <div>
                <div className="flex items-center gap-3 mb-4">
                  <span className="w-8 h-8 bg-[#00E5FF] text-black border-2 border-black flex items-center justify-center font-black text-sm shadow-neo-sm rounded-xl shrink-0">
                    02
                  </span>
                  <h3 className="text-lg font-black uppercase">
                    Analyze dependencies
                  </h3>
                </div>
                <p className="text-xs text-[#4C566A] dark:text-[#D8DEE9] font-semibold leading-relaxed mb-5">
                  The worker traces dependencies, then DeepSeek reads nodes from the leaves upward. Each parent gets the findings from the nodes it depends on.
                </p>
              </div>

              {/* Golden Yellow Hue Edge Relationship Box */}
              <div className="bg-[#FFE600]/25 dark:bg-[#EBCB8B]/20 border-2 border-black p-3.5 rounded-2xl font-mono text-[11px] space-y-1 shadow-neo-sm">
                <div className="font-extrabold text-[10px] flex items-center justify-between text-[#2E3440] dark:text-[#ECEFF4]">
                  <span className="text-[#D08770] dark:text-[#FFE600]">api-checkout</span>
                  <span className="opacity-60">➔</span>
                  <span className="text-[#7C3AED] dark:text-[#00E5FF]">validateJWT()</span>
                </div>
                <div className="font-extrabold text-[10px] flex items-center justify-between text-[#2E3440] dark:text-[#ECEFF4]">
                  <span className="text-[#7C3AED] dark:text-[#00E5FF]">validateJWT()</span>
                  <span className="opacity-60">➔</span>
                  <span className="text-[#4D7C0F] dark:text-[#84CC16]">users_sessions</span>
                </div>
              </div>
            </div>

            {/* Step 3: Ask */}
            <div className="bg-[#ECEFF4] dark:bg-[#2E3440] border-3 border-black p-6 shadow-neo-lg flex flex-col justify-between rounded-3xl relative">
              <div>
                <div className="flex items-center gap-3 mb-4">
                  <span className="w-8 h-8 bg-[#4D7C0F] text-white border-2 border-black flex items-center justify-center font-black text-sm shadow-neo-sm rounded-xl shrink-0">
                    03
                  </span>
                  <h3 className="text-lg font-black uppercase">
                    Ask
                  </h3>
                </div>
                <p className="text-xs text-[#4C566A] dark:text-[#D8DEE9] font-semibold leading-relaxed mb-5">
                  Explore the graph visually, or just ask in plain English. The assistant follows graph edges, cites source locations and highlights the node it used.
                </p>
              </div>

              {/* Golden Yellow Hue Traversal Output Box */}
              <div className="bg-[#FFE600]/25 dark:bg-[#EBCB8B]/20 border-2 border-black p-3.5 rounded-2xl font-mono text-[11px] space-y-1 shadow-neo-sm">
                <div className="text-[#2E3440] dark:text-[#ECEFF4] font-extrabold text-[10px] truncate">
                  &gt; "What calls validateJWT()?"
                </div>
                <div className="text-[#4D7C0F] dark:text-[#84CC16] font-extrabold text-[10px]">
                  ✓ 3 upstream callers &amp; 1 DB table
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ------------------- SECTION 5: FEATURE GRID ------------------- */}
      <section id="features" className="px-4 sm:px-8 py-10 sm:py-12 max-w-6xl mx-auto">
        <div className="text-center mb-5">
          <h2 className="text-2xl sm:text-4xl font-black uppercase tracking-tight">Feature Specifications</h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Feature 1 */}
          <div className="bg-[#E5E9F0] dark:bg-[#3B4252] border-3 border-black p-6 shadow-neo-lg rounded-3xl">
            <h3 className="text-lg font-black uppercase mb-2">Interactive Knowledge Graph</h3>
            <p className="text-xs text-[#4C566A] dark:text-[#D8DEE9] font-semibold leading-relaxed">
              Find files and symbols in the repository outline. Select a node to see its source location, dependencies and analysis.
            </p>
          </div>

          {/* Feature 2 */}
          <div className="bg-[#E5E9F0] dark:bg-[#3B4252] border-3 border-black p-6 shadow-neo-lg rounded-3xl">
            <h3 className="text-lg font-black uppercase mb-2">AI Chat, Grounded in Structure</h3>
            <p className="text-xs text-[#4C566A] dark:text-[#D8DEE9] font-semibold leading-relaxed">
              Ask "what calls this function" or "which services depend on this table" and get answers pulled from real graph traversal, not fuzzy text matching.
            </p>
          </div>

          {/* Feature 3 */}
          <div className="bg-[#E5E9F0] dark:bg-[#3B4252] border-3 border-black p-6 shadow-neo-lg rounded-3xl">
            <h3 className="text-lg font-black uppercase mb-2">Commit-Level Code History</h3>
            <p className="text-xs text-[#4C566A] dark:text-[#D8DEE9] font-semibold leading-relaxed">
              Inspect recorded commits and their affected files from the graph.
            </p>
          </div>

          {/* Feature 4 */}
          <div className="bg-[#E5E9F0] dark:bg-[#3B4252] border-3 border-black p-6 shadow-neo-lg rounded-3xl">
            <h3 className="text-lg font-black uppercase mb-2">Typed Dependency Model</h3>
            <p className="text-xs text-[#4C566A] dark:text-[#D8DEE9] font-semibold leading-relaxed">
              Services, functions, classes, API endpoints, database tables, and external packages, each modeled with their real relationships to everything else in the system.
            </p>
          </div>
        </div>
      </section>

      {/* ------------------- SECTION 6: TECH STACK STRIP ------------------- */}
      <section id="tech-stack" className="px-4 sm:px-8 py-10 sm:py-12 bg-[#D8DEE9] dark:bg-[#3B4252] border-y-3 border-black">
        <div className="max-w-5xl mx-auto flex flex-col md:flex-row items-center justify-between gap-6 text-center md:text-left">
          <div>

            <h3 className="text-base sm:text-lg font-extrabold uppercase">
              Built with Tree-sitter, Sarvam DeepSeek, Next.js, and PostgreSQL
            </h3>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2">
            <span className="bg-[#ECEFF4] dark:bg-[#2E3440] text-black dark:text-white border-2 border-black px-3.5 py-1 text-xs font-extrabold uppercase shadow-neo-sm rounded-full">
              Tree-sitter AST
            </span>
            <span className="bg-[#FFE600] text-black border-2 border-black px-3.5 py-1 text-xs font-extrabold uppercase shadow-neo-sm rounded-full">
              Sarvam DeepSeek
            </span>
            <span className="bg-[#00E5FF] text-black border-2 border-black px-3.5 py-1 text-xs font-extrabold uppercase shadow-neo-sm rounded-full">
              Next.js 16 App Router
            </span>
            <span className="bg-[#B48EAD] text-black border-2 border-black px-3.5 py-1 text-xs font-extrabold uppercase shadow-neo-sm rounded-full">
              SVG explorer
            </span>
          </div>
        </div>
      </section>

      {/* ------------------- SECTION 7: CLOSING CTA / FOOTER ------------------- */}
      <footer className="px-4 sm:px-8 py-10 sm:py-12 max-w-5xl mx-auto text-center">
        <motion.div
          initial={{ opacity: 0, y: 15 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.4 }}
          className="bg-[#FFE600] text-black border-3 border-black p-8 sm:p-12 shadow-neo-lg mb-16 rounded-3xl"
        >
          <h2 className="text-2xl sm:text-4xl font-black uppercase tracking-tight mb-4">
            Stop reading code you didn't write. Ask it.
          </h2>
          <p className="text-xs sm:text-sm font-bold max-w-xl mx-auto mb-8">
            Experience instant visual codebase intelligence with real containment hierarchies and zero physics bounce.
          </p>
          <Link
            href="/console"
            className="inline-flex items-center gap-2.5 bg-white text-black border-3 border-black px-8 py-4 text-sm font-black uppercase shadow-neo-lg hover:translate-x-[2px] hover:translate-y-[2px] hover:shadow-neo active:translate-x-[4px] active:translate-y-[4px] active:shadow-none transition-all rounded-2xl cursor-pointer"
          >
            <span>Start Exploring</span>
            <ArrowRight className="w-5 h-5 text-[#7C3AED] stroke-[3]" />
          </Link>
        </motion.div>

        <div className="pt-8 border-t-2 border-black/20 flex flex-col sm:flex-row items-center justify-between text-xs font-bold uppercase text-[#4C566A] dark:text-[#D8DEE9] gap-4">
          <div className="flex items-center gap-2">
            <span>© DevAtlas 2026</span>
            <span className="text-black/40 dark:text-white/40">•</span>
            <a 
              href="https://github.com/monojitgoswami69/rasmalai-hexafalls226" 
              target="_blank" 
              rel="noopener noreferrer"
              className="hover:text-[#7C3AED] dark:hover:text-[#00E5FF] transition-colors flex items-center gap-1.5 hover:underline"
              title="GitHub Repository"
            >
              <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                <path fillRule="evenodd" clipRule="evenodd" d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z" />
              </svg>
              <span>GitHub</span>
            </a>
          </div>
          <div className="flex items-center gap-4">
            <a href="#hero" onClick={(e) => handleScrollToSection(e, 'hero')} className="hover:underline">Back to top ↑</a>
          </div>
        </div>
      </footer>
      </main>
    </div>
  );
}
