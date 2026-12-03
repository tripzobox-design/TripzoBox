import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Send, Users, Compass, Search, ArrowLeft, Flag, ShieldAlert } from 'lucide-react';
import { ChatThread } from '../types';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Avatar } from '../components/ui/Avatar';
import { Button } from '../components/ui/Button';
import { SafeImage } from '../components/common/SafeImage';
import { messagesApi } from '../lib/api';
import { ReportModal } from '../components/safety/ReportModal';
import { EmergencyAssistanceModal } from '../components/safety/EmergencyAssistanceModal';

export const MessagesPage: React.FC = () => {
  const { user, isLoggedIn } = useAuth();
  const { error: showError } = useToast();
  const [searchParams] = useSearchParams();
  const requestedTripId = searchParams.get('tripId');
  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [isLoadingThreads, setIsLoadingThreads] = useState<boolean>(true);
  const [activeThreadId, setActiveThreadId] = useState<string>('');
  const [messageText, setMessageText] = useState('');
  const [mobileChatOpen, setMobileChatOpen] = useState(Boolean(requestedTripId));
  const [threadQuery, setThreadQuery] = useState('');
  const [isSending, setIsSending] = useState(false);

  // Safety Modals
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [emergencyModalOpen, setEmergencyModalOpen] = useState(false);

  const loadThreads = useCallback(async (isInitial = false) => {
    if (!isLoggedIn) {
      setThreads([]);
      setActiveThreadId('');
      setIsLoadingThreads(false);
      return;
    }
    try {
      const serverThreads = await messagesApi.getThreads();
      if (!Array.isArray(serverThreads)) return;
      setThreads(serverThreads);
      setActiveThreadId((prev) => {
        if (requestedTripId) {
          const matched = serverThreads.find((t: any) => t.tripId === requestedTripId);
          if (matched) return matched.id;
        }
        return serverThreads.some((t: any) => t.id === prev) ? prev : serverThreads[0]?.id || '';
      });
    } catch {
      // Keep current threads on transient network error
    } finally {
      if (isInitial) setIsLoadingThreads(false);
    }
  }, [isLoggedIn, requestedTripId]);

  useEffect(() => {
    if (!isLoggedIn) {
      setThreads([]);
      setActiveThreadId('');
      setIsLoadingThreads(false);
      return;
    }

    setIsLoadingThreads(true);
    void loadThreads(true);

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadThreads();
      }
    }, 5000);

    const handleWake = () => {
      if (document.visibilityState === 'visible') {
        void loadThreads();
      }
    };
    window.addEventListener('focus', handleWake);
    document.addEventListener('visibilitychange', handleWake);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', handleWake);
      document.removeEventListener('visibilitychange', handleWake);
    };
  }, [isLoggedIn, user?.id, loadThreads]);

  const activeThread = threads.find((t) => t.id === activeThreadId) || threads[0];

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSending || !messageText.trim() || !activeThread?.tripId) return;
    setIsSending(true);

    const textToSend = messageText.trim();
    const tempId = `temp_${Date.now()}`;
    const newMsg = {
      id: tempId,
      senderName: user.name,
      avatarUrl: user.avatarUrl,
      isCurrentUser: true,
      text: textToSend,
      time: 'Just now',
    };

    setThreads((prev) =>
      prev.map((t) => {
        if (t.id === activeThread.id) {
          return {
            ...t,
            lastMessage: textToSend,
            time: 'Just now',
            messages: [...t.messages, newMsg],
          };
        }
        return t;
      })
    );

    setMessageText('');

    try {
      await messagesApi.sendMessage(activeThread.tripId, textToSend);
      void loadThreads();
    } catch (err: any) {
      setThreads((prev) =>
        prev.map((t) =>
          t.id === activeThread.id
            ? { ...t, messages: t.messages.filter((m) => m.id !== tempId) }
            : t
        )
      );
      setMessageText(textToSend);
      showError(err?.response?.data?.message || err?.message || 'Failed to send message');
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className={`flex flex-col gap-3 sm:gap-4 text-left w-full min-w-0 max-w-6xl mx-auto md:h-[calc(100dvh-160px)] md:min-h-[400px] ${mobileChatOpen ? 'h-[calc(100dvh-148px)] min-h-[260px]' : ''}`}>
      <div>
        <h1 className="font-heading font-bold text-2xl text-text">
          Trip Messages
        </h1>
        <p className="text-xs sm:text-sm text-text-muted mt-0.5">
          Group coordination and discussions for your confirmed trips.
        </p>
      </div>

      {isLoadingThreads && threads.length === 0 ? (
        <div className="bg-white rounded-2xl border border-border shadow-card p-10 text-center space-y-3">
          <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-xs sm:text-sm text-text-muted">Loading trip conversations...</p>
        </div>
      ) : threads.length === 0 || !activeThread ? (
        <div className="bg-white rounded-2xl border border-border shadow-card p-10 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-primary flex items-center justify-center mx-auto">
            <Compass className="w-6 h-6" />
          </div>
          <h3 className="font-heading font-bold text-base text-text">No trip conversations yet</h3>
          <p className="text-xs sm:text-sm text-text-muted max-w-md mx-auto">
            Once you create or join an adventure trip, your group chat threads will appear here.
          </p>
        </div>
      ) : (
      <div className="flex-1 min-h-0 bg-white rounded-2xl border border-border shadow-card overflow-hidden grid grid-cols-1 md:grid-cols-3">
        {/* Left Pane: Threads List */}
        <div className={`${mobileChatOpen ? 'hidden md:flex' : 'flex'} min-h-0 border-r border-border flex-col h-full bg-white`}>
          <div className="p-4 border-b border-border">
            <div className="relative">
              <Search className="w-4 h-4 text-text-subtle absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search trip chats..."
                aria-label="Search trip chats"
                value={threadQuery}
                onChange={(event) => setThreadQuery(event.target.value)}
                className="w-full bg-light-bg text-xs rounded-xl pl-9 pr-3 py-2 outline-none border border-border"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-border/60">
            {threads.filter((thread) => thread.tripName.toLowerCase().includes(threadQuery.toLowerCase())).map((thread) => {
              const isActive = thread.id === activeThreadId;
              return (
                <button
                  type="button"
                  key={thread.id}
                  onClick={() => { setActiveThreadId(thread.id); setMobileChatOpen(true); }}
                  className={`w-full text-left p-4 flex items-start gap-3 cursor-pointer transition-colors ${
                    isActive ? 'bg-accent/20' : 'hover:bg-light-bg'
                  }`}
                >
                  <SafeImage
                    src={thread.coverImage}
                    alt={thread.tripName}
                    containerClassName="w-11 h-11 rounded-xl shrink-0"
                    className="w-11 h-11 rounded-xl object-cover shrink-0 border border-border"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="font-semibold text-xs sm:text-sm text-text truncate min-w-0">
                        {thread.tripName}
                      </h4>
                      <span className="text-[10px] text-text-subtle whitespace-nowrap shrink-0">
                        {thread.time}
                      </span>
                    </div>
                    <p className="text-xs text-text-muted truncate mt-0.5">
                      {thread.lastMessage}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right Pane: Active Thread Discussion */}
        <div className={`${mobileChatOpen ? 'flex' : 'hidden md:flex'} min-h-0 min-w-0 md:col-span-2 flex-col h-full bg-light-bg/50`}>
          {/* Thread Header */}
          <div className="p-3 sm:p-4 bg-white border-b border-border flex items-center justify-between gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3">
              <button type="button" aria-label="Back to conversations" onClick={() => setMobileChatOpen(false)} className="md:hidden p-2 -ml-1.5 shrink-0 rounded-lg hover:bg-light-bg"><ArrowLeft className="w-5 h-5" /></button>
              <SafeImage
                src={activeThread.coverImage}
                alt={activeThread.tripName}
                containerClassName="w-9 h-9 sm:w-10 sm:h-10 rounded-xl shrink-0"
                className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl object-cover border border-border"
              />
              <div className="min-w-0 flex-1">
                <h3 className="font-heading font-bold text-sm sm:text-base text-text truncate">
                  {activeThread.tripName}
                </h3>
                <p className="text-xs text-text-muted flex items-center gap-1 truncate">
                  <Users className="w-3.5 h-3.5 text-primary shrink-0" />
                  <span className="truncate">{activeThread.membersCount} trip members</span>
                </p>
              </div>
            </div>

            {/* Safety & Emergency Quick Actions */}
            <div className="flex items-center gap-1 sm:gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setEmergencyModalOpen(true)}
                className="p-2 text-red-600 hover:bg-red-50 rounded-xl transition-colors"
                title="Emergency Assistance"
              >
                <ShieldAlert className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={() => setReportModalOpen(true)}
                className="p-2 text-gray-400 hover:text-red-600 hover:bg-gray-50 rounded-xl transition-colors"
                title="Report Suspicious Message or Behaviour"
              >
                <Flag className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Messages Container */}
          <div className="flex-1 min-h-0 p-3 sm:p-6 overflow-y-auto space-y-4">
            {activeThread.messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex items-start gap-3 max-w-[85%] ${
                  msg.isCurrentUser ? 'ml-auto flex-row-reverse' : ''
                }`}
              >
                <Avatar src={msg.avatarUrl} name={msg.senderName} size="xs" />
                <div>
                  <div
                    className={`flex items-center gap-2 mb-1 text-[11px] ${
                      msg.isCurrentUser ? 'justify-end' : ''
                    }`}
                  >
                    <span className="font-semibold text-text">{msg.senderName}</span>
                    <span className="text-text-subtle">{msg.time}</span>
                  </div>
                  <div
                    className={`p-3.5 rounded-2xl text-xs sm:text-sm leading-relaxed break-words [overflow-wrap:anywhere] ${
                      msg.isCurrentUser
                        ? 'bg-primary text-white rounded-tr-none'
                        : 'bg-white text-text border border-border rounded-tl-none shadow-subtle'
                    }`}
                  >
                    {msg.text}
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Message Input Footer */}
          <form onSubmit={handleSendMessage} className="p-3 bg-white border-t border-border flex gap-2">
            <input
              type="text"
              value={messageText}
              onChange={(e) => setMessageText(e.target.value)}
              placeholder="Send a message to trip group..."
              aria-label="Message"
              className="min-w-0 flex-1 bg-light-bg text-sm rounded-xl px-3 py-2.5 outline-none border border-border focus:border-primary"
            />
            <Button
              type="submit"
              variant="primary"
              size="sm"
              disabled={isSending || !messageText.trim()}
              icon={<Send className="w-4 h-4" />}
              className="px-4"
            >
              Send
            </Button>
          </form>
        </div>
      </div>
      )}

      {/* Trust & Safety Modals */}
      {activeThread && (
        <>
          <ReportModal
            isOpen={reportModalOpen}
            onClose={() => setReportModalOpen(false)}
            targetType="message"
            targetId={activeThread.id}
            targetName={`Chat in ${activeThread.tripName}`}
          />
          <EmergencyAssistanceModal
            isOpen={emergencyModalOpen}
            onClose={() => setEmergencyModalOpen(false)}
            tripId={activeThread.tripId}
            tripTitle={activeThread.tripName}
          />
        </>
      )}
    </div>
  );
};
