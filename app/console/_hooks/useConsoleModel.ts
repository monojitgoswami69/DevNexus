import React, { useState, useEffect, useCallback, useRef } from 'react';
import { signIn, signOut } from 'next-auth/react';
import type { GitHubRepoItem, RepoItem } from '@/app/console/types';
import { isGitHubRepo, isRepoItem } from '@/app/console/types';
import { errorText, isRecord } from '@/lib/wire';
import { generateShareCode, demoRepo } from '@/app/console/workspace';
import { useConsoleIdentity } from '@/app/console/_hooks/useConsoleIdentity';
import { useIndexPolling } from '@/app/console/_hooks/useIndexPolling';

export function useConsoleModel() {
  const { session, mounted, showLoader, isLocalInstance, hasGithubSignIn, isLoggedIn, isAuthLoading, user } = useConsoleIdentity();
  const githubReposOwnerId = useRef<string | null>(null);
  // Repos State — starts empty, populated from DB
  const [repos, setRepos] = useState<RepoItem[]>([]);
  const [isLoadingRepos, setIsLoadingRepos] = useState(false);
  const [indexesError, setIndexesError] = useState('');

  // GitHub repos from API
  const [githubRepos, setGithubRepos] = useState<GitHubRepoItem[]>([]);
  const [isLoadingGithubRepos, setIsLoadingGithubRepos] = useState(false);
  const [githubError, setGithubError] = useState('');

  // Form & Interaction State
  const [newRepoUrl, setNewRepoUrl] = useState('');
  const [urlError, setUrlError] = useState('');
  const [activeShareRepo, setActiveShareRepo] = useState<RepoItem | null>(null);
  const [initialShareRepo, setInitialShareRepo] = useState<RepoItem | null>(null);
  const [showAddMenu, setShowAddMenu] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showAccessCodeModal, setShowAccessCodeModal] = useState(false);
  const [showGithubRepoPicker, setShowGithubRepoPicker] = useState(false);
  const [isConnectingGithub, setIsConnectingGithub] = useState(false);
  const [githubSearchQuery, setGithubSearchQuery] = useState('');
  const [inputAccessCode, setInputAccessCode] = useState('');
  const [accessCodeError, setAccessCodeError] = useState('');
  const [isCheckingAccessCode, setIsCheckingAccessCode] = useState(false);
  const [activeActionDialog, setActiveActionDialog] = useState<{
    type: 'reindex' | 'stop' | 'delete' | 'info';
    repoId: string;
    repoName: string;
    errorMessage?: string | undefined;
    targetRect?: { top: number; right: number; width: number; height: number } | null;
  } | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedAccessCode, setCopiedAccessCode] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | 'Ready' | 'Indexing' | 'Failed'>('All');

  // Show auto-dismiss toast
  const triggerToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 4000);
  }, []);

  // Sign In Handler — real GitHub OAuth redirect
  const handleSignIn = () => {
    signIn('github');
  };

  // Sign Out Handler — real NextAuth sign out
  const handleSignOut = () => {
    signOut();
  };

  const { startIndexingPipeline, watchIndexingJob, stopWatching, stopAllWatching } = useIndexPolling(setRepos, triggerToast);
  const fetchGeneration = useRef(0);

  // Fetch indexes from DB when logged in
  const fetchIndexes = useCallback(async (signal?: AbortSignal) => {
    if (!isLoggedIn) return;
    const generation = ++fetchGeneration.current;
    setIsLoadingRepos(true);
    setIndexesError('');
    try {
      const res = await fetch('/api/indexes', signal ? { signal } : {});
      if (res.ok) {
        const data: unknown = await res.json();
        if (!Array.isArray(data) || !data.every(isRepoItem)) throw new Error('Invalid index listing');
        if (signal?.aborted || fetchGeneration.current !== generation) return;
        const dbRepos = data.filter(r => r.id !== 'permanent-demo-repo');
        for (const index of dbRepos) {
          if (index.jobId) watchIndexingJob(index.id, index.jobId);
        }
        setRepos(dbRepos.some(r => r.isDemoRepo) ? dbRepos : [demoRepo, ...dbRepos]);
      } else {
        throw new Error(`Index listing returned HTTP ${res.status}`);
      }
    } catch (error) {
      if (signal?.aborted || fetchGeneration.current !== generation) return;
      console.error('Failed to fetch indexes:', error);
      setIndexesError('Unable to load your indexes.');
    } finally {
      if (!signal?.aborted && fetchGeneration.current === generation) setIsLoadingRepos(false);
    }
  }, [isLoggedIn, watchIndexingJob]);

  useEffect(() => {
    const controller = new AbortController();
    if (isLoggedIn) {
      void fetchIndexes(controller.signal);
    } else {
      fetchGeneration.current++;
      stopAllWatching();
      setIndexesError('');
      setRepos([demoRepo]);
    }
    return () => controller.abort();
  }, [isLoggedIn, session?.user?.id, fetchIndexes, stopAllWatching]);

  // Fetch GitHub repos from API when modal opens
  const fetchGithubRepos = useCallback(async () => {
    const ownerId = String(session?.user?.githubId ?? session?.user?.email ?? 'anon');
    const isSameUser = githubReposOwnerId.current === ownerId;
    githubReposOwnerId.current = ownerId;
    if (isSameUser && githubRepos.length > 0) return; // Already fetched for this user
    if (githubRepos.length > 0) {
      // Account switched — drop the previous user's cached repositories.
      setGithubRepos([]);
      setGithubSearchQuery('');
    }
    setIsLoadingGithubRepos(true);
    setGithubError('');
    try {
      const res = await fetch('/api/github/repos');
      if (res.ok) {
        const data: unknown = await res.json();
        if (!Array.isArray(data) || !data.every(isGitHubRepo)) throw new Error('Invalid GitHub repository listing');
        if (githubReposOwnerId.current === ownerId) setGithubRepos(data);
      } else throw new Error(`GitHub listing returned HTTP ${res.status}`);
    } catch (error) {
      console.error('Failed to fetch GitHub repos:', error);
      if (githubReposOwnerId.current === ownerId) setGithubError('Unable to load repositories from GitHub.');
    } finally {
      if (githubReposOwnerId.current === ownerId) setIsLoadingGithubRepos(false);
    }
  }, [githubRepos.length, session?.user?.githubId, session?.user?.email]);

  // Add Repo Form Submission — POST to API + client-side pipeline simulation
  const handleAddRepo = async (e: React.FormEvent) => {
    e.preventDefault();
    setUrlError('');

    if (!newRepoUrl.trim()) {
      setUrlError('Please enter a repository URL');
      return;
    }

    // Basic input check — GitHub URLs or absolute local paths (native analysis).
    const cleanUrl = newRepoUrl.trim();
    const isLocalPath = cleanUrl.startsWith('/') || cleanUrl.startsWith('~/');
    if (!isLocalPath && !cleanUrl.includes('github.com') && !cleanUrl.startsWith('http')) {
      setUrlError('Invalid repository URL format. Example: https://github.com/owner/repo — or an absolute local path like /Users/you/project');
      return;
    }

    // Extract repository name
    let repoName: string;
    if (isLocalPath) {
      repoName = cleanUrl.replace(/\/+$/, '').split('/').filter(Boolean).pop() || 'local-project';
    } else {
      repoName = cleanUrl.replace(/^https?:\/\/(www\.)?github\.com\//, '');
      if (!repoName.includes('/')) {
        const username = String((session?.user as Record<string, unknown>)?.username || 'user');
        repoName = `${username}/${repoName || 'new-indexed-repo'}`;
      }
    }

    try {
      const res = await fetch('/api/indexes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ repoName, repoUrl: cleanUrl }),
      });

      if (res.ok) {
        const newRepo: unknown = await res.json();
        if (!isRepoItem(newRepo)) throw new Error('Invalid index creation response');
        fetchGeneration.current++;
        setRepos(prev => [newRepo, ...prev]);
        setNewRepoUrl('');
        setShowCreateModal(false);
        triggerToast(`Added ${repoName} to indexing queue.`);

        // Real Indexing Pipeline Trigger & Polling via /api/analyze
        startIndexingPipeline(newRepo.id, cleanUrl);
      } else {
        const err = await res.json();
        setUrlError(errorText(err, 'Failed to create index'));
      }
    } catch (error) {
      console.error('Add repo error:', error);
      setUrlError('Failed to create index. Please try again.');
    }
  };

  // Helper to open independent action dialog
  const handleOpenActionDialog = (
    e: React.MouseEvent<HTMLButtonElement>,
    type: 'reindex' | 'stop' | 'delete' | 'info',
    repo: RepoItem
  ) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    setActiveActionDialog({
      type,
      repoId: repo.id,
      repoName: repo.name,
      errorMessage: repo.errorMessage,
      targetRect: {
        top: rect.top,
        right: rect.right,
        width: rect.width,
        height: rect.height,
      }
    });
  };

  // Stop Indexing action
  const handleStopIndexing = async (id: string, name: string) => {
    const repo = repos.find((item) => item.id === id);
    if (!repo?.jobId) {
      stopWatching(id);
      setRepos(prev => prev.map(item => item.id === id ? {
        ...item, status: 'Failed', stageLabel: 'Failed', progress: 0, jobId: undefined, errorMessage: 'Indexing cancelled by user.',
      } : item));
      triggerToast(`Cancelled indexing dispatch for ${name}.`);
      return;
    }

    try {
      const response = await fetch('/api/analyze/cancel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ job_id: repo.jobId, index_id: id }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || 'Cancellation failed');
      watchIndexingJob(id, repo.jobId);
      triggerToast(`Cancellation requested for ${name}.`);
    } catch (error) {
      triggerToast(`Unable to cancel ${name}: ${error instanceof Error ? error.message : 'request failed'}`);
    }
  };

  // Re-index action
  const handleReindex = (repo: RepoItem) => {
    if (repo.isDemoRepo) {
      triggerToast('The synthetic demo graph is read-only and is always available.');
      return;
    }
    fetchGeneration.current++;
    setRepos(prev => prev.map(r => r.id === repo.id ? {
      ...r,
      status: 'Queued',
      stageLabel: 'Queued',
      progress: 10,
      jobId: undefined,
      nodesCount: 'Queued...',
      errorMessage: undefined
    } : r));
    triggerToast(`Re-indexing triggered for ${repo.name}`);
    startIndexingPipeline(repo.id, repo.url);
  };

  // Delete action — DELETE via API (bypassed for pure frontend demo repo)
  const handleDeleteRepo = async (id: string, name: string) => {
    const repo = repos.find((item) => item.id === id);
    if (repo?.isDemoRepo || id === 'permanent-demo-repo') {
      triggerToast('The synthetic demo graph cannot be deleted.');
      return;
    }

    try {
      const response = await fetch(`/api/indexes/${id}`, { method: 'DELETE' });
      if (!response.ok) throw new Error('Delete request failed');
      stopWatching(id);
      fetchGeneration.current += 1;
      setRepos(prev => prev.filter(r => r.id !== id));
      triggerToast(`Deleted ${name} from your repository list.`);
    } catch (error) {
      console.error('Delete error:', error);
      triggerToast(`Failed to delete ${name}.`);
    }
  };

  // Open Share Modal
  const handleOpenShareModal = (repo: RepoItem) => {
    const clone = JSON.parse(JSON.stringify(repo));
    setActiveShareRepo(clone);
    setInitialShareRepo(clone);
  };

  // Share Code Regeneration (Draft only)
  const handleRegenerateCode = () => {
    if (!activeShareRepo) return;
    const newCode = generateShareCode();
    setActiveShareRepo({ ...activeShareRepo, shareCode: newCode });
  };

  // Visibility Toggle (Draft only)
  const handleToggleVisibility = (visibility: 'Public' | 'Private') => {
    if (!activeShareRepo) return;
    setActiveShareRepo({ ...activeShareRepo, visibility });
  };

  // Save changes handler — PATCH via API (bypassed for pure frontend demo repo)
  const handleSaveShareSettings = async () => {
    if (!activeShareRepo) return;
    if (activeShareRepo.isDemoRepo || activeShareRepo.id === 'permanent-demo-repo') {
      triggerToast('The synthetic demo graph is read-only.');
      setActiveShareRepo(null);
      setInitialShareRepo(null);
      return;
    }

    try {
      const response = await fetch(`/api/indexes/${activeShareRepo.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          visibility: activeShareRepo.visibility,
          shareCode: activeShareRepo.shareCode,
        }),
      });
      if (!response.ok) throw new Error('Share settings request failed');
      setRepos(prev => prev.map(r => r.id === activeShareRepo.id ? activeShareRepo : r));
      triggerToast(`Saved sharing settings for ${activeShareRepo.name}`);
    } catch (error) {
      console.error('Save share settings error:', error);
      triggerToast('Failed to save sharing settings.');
    }
    setActiveShareRepo(null);
    setInitialShareRepo(null);
  };

  // Copy share link
  const handleCopyLink = () => {
    if (!activeShareRepo) return;
    const link = `${typeof window !== 'undefined' ? window.location.origin : 'https://devgraph.app'}/explorer?code=${activeShareRepo.shareCode}`;
    navigator.clipboard.writeText(link);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  // Copy access code
  const handleCopyAccessCode = () => {
    if (!activeShareRepo) return;
    navigator.clipboard.writeText(activeShareRepo.shareCode);
    setCopiedAccessCode(true);
    setTimeout(() => setCopiedAccessCode(false), 2000);
  };

  // Browse GitHub repos handler — fetch real repos from API
  const handleBrowseGithubRepos = () => {
    setIsConnectingGithub(true);
    fetchGithubRepos().then(() => {
      setIsConnectingGithub(false);
      setShowGithubRepoPicker(true);
    });
  };

  // Join workspace using access code with real DB verification
  const handleJoinWithAccessCode = async () => {
    if (!inputAccessCode.trim()) {
      setAccessCodeError('Please enter an access code');
      return;
    }
    const cleanCode = inputAccessCode.trim().toUpperCase();
    if (cleanCode.length < 4) {
      setAccessCodeError('Access code must be at least 4 characters');
      return;
    }

    setAccessCodeError('');
    setIsCheckingAccessCode(true);

    try {
      const res = await fetch('/api/indexes/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accessCode: cleanCode }),
      });

      const data: unknown = await res.json();

      if (!res.ok) {
        if (res.status === 409 && isRecord(data) && isRepoItem(data.index)) {
          // Already have access
          triggerToast(`You already have access to ${data.index.name}`);
          setShowAccessCodeModal(false);
          setInputAccessCode('');
        } else {
          setAccessCodeError(errorText(data, 'Access code does not exist in database'));
        }
        setIsCheckingAccessCode(false);
        return;
      }

      // Successfully joined
      if (!isRecord(data) || !isRepoItem(data.index)) throw new Error('Invalid join response');
      const joined = data.index;
      setRepos(prev => [joined, ...prev]);
      triggerToast(`Added shared index ${data.index.name} using code ${cleanCode}`);
      setShowAccessCodeModal(false);
      setInputAccessCode('');
      setIsCheckingAccessCode(false);
    } catch (error) {
      console.error('Join access code error:', error);
      setAccessCodeError('Failed to check access code. Please try again.');
      setIsCheckingAccessCode(false);
    }
  };

  // Filtered Repos
  const filteredRepos = repos.filter(repo => {
    const matchesSearch = repo.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
                          repo.url.toLowerCase().includes(searchQuery.toLowerCase());

    if (statusFilter === 'All') return matchesSearch;
    if (statusFilter === 'Ready') return matchesSearch && repo.status === 'Ready';
    if (statusFilter === 'Failed') return matchesSearch && repo.status === 'Failed';
    if (statusFilter === 'Indexing') return matchesSearch && (repo.status === 'Queued' || repo.status === 'Parsing' || repo.status === 'Analyzing');
    return matchesSearch;
  });
  return {
    toastMessage,
    setToastMessage,
    isLocalInstance,
    hasGithubSignIn,
    canBrowseGithub: Boolean(session?.user?.githubId),
    isAuthLoading,
    handleSignIn,
    user,
    repos,
    isLoadingRepos,
    indexesError,
    fetchIndexes,
    showAddMenu,
    setShowAddMenu,
    setShowCreateModal,
    setShowAccessCodeModal,
    searchQuery,
    setSearchQuery,
    statusFilter,
    setStatusFilter,
    handleSignOut,
    handleOpenActionDialog,
    handleOpenShareModal,
    filteredRepos,
    activeShareRepo,
    setActiveShareRepo,
    initialShareRepo,
    setInitialShareRepo,
    copiedCode,
    copiedAccessCode,
    handleRegenerateCode,
    handleToggleVisibility,
    handleSaveShareSettings,
    handleCopyLink,
    handleCopyAccessCode,
    activeActionDialog,
    setActiveActionDialog,
    handleStopIndexing,
    handleReindex,
    handleDeleteRepo,
    newRepoUrl,
    setNewRepoUrl,
    urlError,
    setUrlError,
    showCreateModal,
    isConnectingGithub,
    handleAddRepo,
    handleBrowseGithubRepos,
    showAccessCodeModal,
    inputAccessCode,
    setInputAccessCode,
    accessCodeError,
    setAccessCodeError,
    isCheckingAccessCode,
    handleJoinWithAccessCode,
    session,
    githubRepos,
    isLoadingGithubRepos,
    githubError,
    showGithubRepoPicker,
    setShowGithubRepoPicker,
    githubSearchQuery,
    setGithubSearchQuery,
    mounted,
    showLoader,
    isLoggedIn
  };
}

export type ConsoleModel = ReturnType<typeof useConsoleModel>;
