'use client';

import React, { useState, useEffect, useRef, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import DashboardLayout from '@/components/shared/DashboardLayout';
import ConfirmDialog from '@/components/shared/ConfirmDialog';
import WrongAnswerButton from '@/components/chat/WrongAnswerButton';
import { useAuth } from '@/lib/auth';
import { useToast } from '@/components/shared/ToastProvider';
import api from '@/lib/api';
import { formatBlockTime } from '@/lib/schedule';
import { ChatMessage, Task, ScheduleBlock, PendingSchedule } from '@/types';
import { 
  Send, 
  Sparkles, 
  Clock, 
  Calendar, 
  CheckCircle, 
  AlertCircle,
  Loader2,
  ArrowDown,
  Zap,
  BookOpen,
  Timer,
  CalendarCheck,
  Trash2,
  RefreshCw,
  Info,
  PanelRight,
  Plus,
  MessageSquare,
  PanelLeftClose,
  PanelLeft,
  Pencil,
  Undo2
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { formatDistanceToNow } from 'date-fns';
import { Conversation } from '@/types';
import Logo from '@/components/shared/Logo';

const SUGGESTIONS = [
  { label: "Plan my study week", icon: BookOpen },
  { label: "Remind me tomorrow", icon: Timer },
  { label: "Schedule this task", icon: CalendarCheck },
  { label: "Organize my deadline", icon: Zap },
];

function extractMessageId(record: unknown): string | undefined {
  if (!record || typeof record !== 'object') return undefined;
  const obj = record as Record<string, unknown>;
  const raw = obj._id ?? obj.id;
  if (raw == null) return undefined;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    return trimmed && trimmed !== '[object Object]' ? trimmed : undefined;
  }
  if (typeof raw === 'object') {
    const rec = raw as {
      $oid?: string;
      toHexString?: () => string;
      toString?: () => string;
    };
    if (typeof rec.$oid === 'string') return rec.$oid;
    if (typeof rec.toHexString === 'function') {
      const hex = rec.toHexString();
      if (hex && hex !== '[object Object]') return hex;
    }
    if (typeof rec.toString === 'function') {
      const text = rec.toString();
      if (text && text !== '[object Object]') return text;
    }
  }
  return undefined;
}

function hasProposedScheduleBlocks(blocks?: ScheduleBlock[] | null): boolean {
  if (!blocks?.length) return false;
  return blocks.every(
    (block) => !block._id || String(block._id).startsWith('pending-')
  );
}

function toSidebarBlocks(
  blocks: ScheduleBlock[],
  options: { pending?: boolean; prefix?: string } = {}
): ScheduleBlock[] {
  const { pending = false, prefix = 'pending' } = options;
  return blocks.map((block, index) => ({
    ...block,
    _id: block._id || `${prefix}-${index}-${block.date}-${block.startTime}`,
    status: block.status || 'scheduled',
    isPending: pending || String(block._id || '').startsWith('pending-'),
  }));
}

function collectPendingBlocksFromMessages(messages: ChatMessage[]): ScheduleBlock[] {
  const collected: ScheduleBlock[] = [];
  for (const msg of messages) {
    if (msg.role !== 'assistant') continue;
    if (msg.pendingSchedule?.status === 'rejected') continue;
    if (msg.pendingSchedule?.status === 'confirmed') continue;

    const fromPending = msg.pendingSchedule?.blocks;
    const fromMsg = msg.scheduleBlocks;
    const source =
      fromPending?.length && msg.pendingSchedule?.status === 'pending'
        ? fromPending.map((block, index) => ({
            _id: `pending-${msg._id || 'msg'}-${index}`,
            userId: '',
            taskId: msg.pendingSchedule?.taskId || msg.task?._id || '',
            title: block.title,
            date: block.date,
            startTime: block.startTime,
            endTime: block.endTime,
            durationMinutes: block.durationMinutes,
            status: 'scheduled' as const,
            isPending: true,
          }))
        : needsScheduleConfirm(msg) && fromMsg?.length
          ? toSidebarBlocks(fromMsg, { pending: true, prefix: `pending-${msg._id || 'msg'}` })
          : [];

    for (const block of source) {
      if (!collected.some((b) => b._id === block._id)) {
        collected.push(block);
      }
    }
  }
  return collected;
}

function mergeSidebarBlocks(existing: ScheduleBlock[], incoming: ScheduleBlock[]): ScheduleBlock[] {
  const merged = [...existing];
  for (const block of incoming) {
    const duplicate = merged.some(
      (b) =>
        b._id === block._id ||
        (b.date === block.date &&
          b.startTime === block.startTime &&
          b.endTime === block.endTime &&
          b.title === block.title)
    );
    if (!duplicate) merged.push(block);
  }
  return merged;
}

type TaskPriority = Task['priority'];

const PRIORITY_OPTIONS: Array<{ value: TaskPriority; label: string }> = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Med' },
  { value: 'high', label: 'High' },
];

function PriorityPicker({
  value,
  disabled,
  onChange,
  compact = false,
}: {
  value: TaskPriority;
  disabled?: boolean;
  onChange: (priority: TaskPriority) => void;
  compact?: boolean;
}) {
  const active = value || 'medium';
  return (
    <div
      role="group"
      aria-label="Priority"
      className={`inline-flex items-center rounded-lg bg-slate-950/80 border border-slate-700/80 p-0.5 ${
        disabled ? 'opacity-50 pointer-events-none' : ''
      }`}
    >
      {PRIORITY_OPTIONS.map((option) => {
        const selected = active === option.value;
        const activeTone =
          option.value === 'high'
            ? 'bg-red-500/20 text-red-300'
            : option.value === 'medium'
              ? 'bg-blue-500/20 text-blue-300'
              : 'bg-slate-600/40 text-slate-300';
        return (
          <button
            key={option.value}
            type="button"
            disabled={disabled}
            onClick={() => {
              if (option.value !== active) onChange(option.value);
            }}
            className={`${compact ? 'px-2 py-1 text-[9px]' : 'px-2.5 py-1 text-[10px]'} rounded-md font-semibold tracking-wide transition-colors cursor-pointer ${
              selected
                ? `${activeTone} shadow-sm`
                : 'text-slate-500 hover:text-slate-300'
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

function needsScheduleConfirm(msg: ChatMessage): boolean {
  if (msg.pendingSchedule?.status === 'confirmed' || msg.pendingSchedule?.status === 'rejected') {
    return false;
  }
  if (msg.pendingSchedule?.status === 'pending') return true;
  if (msg.pendingSchedule?.kind === 'blocks' || msg.pendingSchedule?.kind === 'slot') return true;
  if (msg.pendingScheduleConfirmation && msg.pendingSchedule) return true;
  if (msg.suggestedSlots?.length && msg.actionTaken === 'suggest_times') return true;
  return false;
}

function getConfirmMessageId(msg: ChatMessage): string | undefined {
  return extractMessageId(msg);
}

function collectTaskIdsFromMessage(msg: ChatMessage): string[] {
  const ids = new Set<string>();
  if (msg.task?._id) ids.add(msg.task._id);
  msg.tasks?.forEach((task) => {
    if (task?._id) ids.add(task._id);
  });
  if (msg.pendingSchedule?.taskId) ids.add(String(msg.pendingSchedule.taskId));
  return [...ids];
}

function isResolvedScheduleProposal(msg: ChatMessage): boolean {
  const status = msg.pendingSchedule?.status;
  return status === 'confirmed' || status === 'rejected';
}

function shouldShowSuggestedSlots(msg: ChatMessage): boolean {
  if (isResolvedScheduleProposal(msg)) return false;
  return Boolean(msg.suggestedSlots?.length && needsScheduleConfirm(msg));
}

function shouldShowScheduleCard(msg: ChatMessage): boolean {
  if (msg.pendingSchedule?.status === 'confirmed' || msg.pendingSchedule?.status === 'rejected') {
    return false;
  }
  return Boolean(
    msg.tasks?.length ||
      msg.task ||
      (msg.scheduleBlocks && msg.scheduleBlocks.length > 0)
  );
}

function clearProposalForTask(msg: ChatMessage, taskId: string): ChatMessage {
  const related =
    msg.task?._id === taskId ||
    msg.tasks?.some((t) => t._id === taskId) ||
    String(msg.pendingSchedule?.taskId || '') === String(taskId);

  if (!related) return msg;

  return normalizeMessage({
    ...msg,
    task: msg.task?._id === taskId ? null : msg.task,
    tasks: msg.tasks?.filter((t) => t._id !== taskId) || [],
    scheduleBlocks: [],
    suggestedSlots: [],
    needsConfirmation: false,
    pendingScheduleConfirmation: false,
    pendingSchedule: msg.pendingSchedule
      ? {
          ...msg.pendingSchedule,
          status: 'rejected',
          taskId: null,
        }
      : null,
  });
}

/** Undo deletes the task, so it is offered only when the reply did not change an existing one. */
function canUndo(msg: ChatMessage): boolean {
  return msg.actionTaken !== 'reschedule_task' && msg.actionTaken !== 'complete_task';
}

function hasSuggestedTask(msg: ChatMessage): boolean {
  return Boolean(msg.task || msg.tasks?.length);
}


function normalizeMessage(msg: ChatMessage): ChatMessage {
  const content =
    typeof msg.content === 'string'
      ? msg.content
      : (msg.content as { content?: string })?.content || '';

  const pendingSchedule = msg.pendingSchedule ?? null;
  const isPending = pendingSchedule?.status === 'pending';
  const isResolved = isResolvedScheduleProposal(msg);

  let suggestedSlots = msg.suggestedSlots;
  if (isResolved) {
    suggestedSlots = [];
  } else if (isPending && pendingSchedule?.kind === 'slot' && pendingSchedule.slots?.length) {
    suggestedSlots = pendingSchedule.slots;
  }

  let scheduleBlocks = msg.scheduleBlocks;
  if (isResolved) {
    scheduleBlocks = [];
  } else if (isPending && pendingSchedule?.kind === 'blocks' && pendingSchedule.blocks?.length) {
    scheduleBlocks = pendingSchedule.blocks.map((block, index) => ({
      _id: `pending-${index}`,
      userId: '',
      taskId: pendingSchedule.taskId || '',
      title: block.title,
      date: block.date,
      startTime: block.startTime,
      endTime: block.endTime,
      durationMinutes: block.durationMinutes,
      status: 'scheduled' as const,
    }));
  } else if (hasProposedScheduleBlocks(scheduleBlocks)) {
    scheduleBlocks = scheduleBlocks!.map((block, index) => ({
      ...block,
      _id: block._id || `pending-${index}`,
    }));
  }

  const pendingScheduleConfirmation =
    msg.pendingScheduleConfirmation ?? isPending ?? hasProposedScheduleBlocks(scheduleBlocks);

  return {
    ...msg,
    _id: extractMessageId(msg),
    content,
    suggestedSlots,
    scheduleBlocks,
    pendingScheduleConfirmation,
  };
}

// Framer motion variants for listing cards
const containerVariants = {
  hidden: { opacity: 0 },
  show: {
    opacity: 1,
    transition: { staggerChildren: 0.05 }
  }
};

const itemVariants = {
  hidden: { opacity: 0, x: 25 },
  show: { opacity: 1, x: 0, transition: { type: 'spring' as const, stiffness: 300, damping: 25 } }
};

function ChatContent() {
  const searchParams = useSearchParams();
  const initialPrompt = searchParams.get('prompt');
  const { success, error: toastError } = useToast();
  
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [loadingConversations, setLoadingConversations] = useState(true);
  const [showConvSidebar, setShowConvSidebar] = useState(true);
  const [pendingDelete, setPendingDelete] = useState<{ id: string; title: string } | null>(null);
  const [pendingBlockDelete, setPendingBlockDelete] = useState<string | null>(null);
  const [isDeletingChat, setIsDeletingChat] = useState(false);
  const [isDeletingBlock, setIsDeletingBlock] = useState(false);
  const [undoingTaskId, setUndoingTaskId] = useState<string | null>(null);
  const [inputValue, setInputValue] = useState('');
  const isAdmin = useAuth().user?.role === 'admin';
  const [isSending, setIsSending] = useState(false);
  const [confirmingScheduleId, setConfirmingScheduleId] = useState<string | null>(null);
  const [confirmingTaskId, setConfirmingTaskId] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);
  const [showScrollDown, setShowScrollDown] = useState(false);
  
  // Real-time timeline preview states
  const [timelineBlocks, setTimelineBlocks] = useState<ScheduleBlock[]>([]);
  const [timelineDate, setTimelineDate] = useState<string | null>(null);
  const [sessionBlocks, setSessionBlocks] = useState<ScheduleBlock[]>([]);
  const [previewTab, setPreviewTab] = useState<'today' | 'session'>('today');
  const [loadingTimeline, setLoadingTimeline] = useState(false);
  // A red dot on "New Scheduled" until the user opens it.
  const [hasUnseenBlocks, setHasUnseenBlocks] = useState(false);
  useEffect(() => {
    if (previewTab === 'session' && hasUnseenBlocks) setHasUnseenBlocks(false);
  }, [previewTab, hasUnseenBlocks]);
  const [updatingPriorityId, setUpdatingPriorityId] = useState<string | null>(null);
  const [showSidebar, setShowSidebar] = useState(true);
  
  const chatEndRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    initConversations();
    fetchTimeline();
  }, []);

  useEffect(() => {
    if (activeConversationId) {
      fetchHistory(activeConversationId);
      setSessionBlocks([]);
    }
  }, [activeConversationId]);

  useEffect(() => {
    // If redirected with a dashboard shortcut, send it once a conversation is ready
    if (initialPrompt && activeConversationId && messages.length === 0 && !isSending && !loadingConversations) {
      handleSend(initialPrompt);
    }
  }, [initialPrompt, activeConversationId, messages.length, loadingConversations]);

  useEffect(() => {
    scrollToBottom();
  }, [messages, isSending]);

  // Track scroll position for "scroll to bottom" button
  const handleScroll = () => {
    if (!scrollContainerRef.current) return;
    const { scrollTop, scrollHeight, clientHeight } = scrollContainerRef.current;
    setShowScrollDown(scrollHeight - scrollTop - clientHeight > 100);
  };

  const initConversations = async () => {
    try {
      setLoadingConversations(true);
      const response = await api.get('/chat/conversations');
      if (response.data?.success) {
        let list: Conversation[] = response.data.data.conversations || [];
        if (list.length === 0) {
          const created = await api.post('/chat/conversations', { title: 'New Chat' });
          if (created.data?.success && created.data?.data?.conversation) {
            list = [created.data.data.conversation];
          }
        }
        setConversations(list);
        if (list.length > 0) {
          setActiveConversationId(extractMessageId(list[0]) || String(list[0]._id));
        }
      }
    } catch (err: any) {
      console.warn('Failed to load conversations:', err.message || err);
      setApiError(err.message || 'Failed to load conversations.');
    } finally {
      setLoadingConversations(false);
    }
  };

  const fetchConversations = async () => {
    try {
      const response = await api.get('/chat/conversations');
      if (response.data?.success) {
        setConversations(response.data.data.conversations || []);
      }
    } catch (err: any) {
      console.warn('Failed to refresh conversations:', err.message || err);
    }
  };

  const handleNewChat = async () => {
    try {
      const response = await api.post('/chat/conversations', { title: 'New Chat' });
      if (response.data?.success && response.data?.data?.conversation) {
        const newConv = response.data.data.conversation;
        setConversations(prev => [newConv, ...prev]);
        setActiveConversationId(newConv._id);
        setMessages([]);
        setSessionBlocks([]);
        setApiError(null);
      }
    } catch (err: any) {
      setApiError(err.message || 'Failed to create new chat.');
    }
  };

  const handleSelectConversation = (id: string) => {
    if (id === activeConversationId) return;
    setActiveConversationId(id);
    setApiError(null);
  };

  const handleDeleteConversation = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const conversation = conversations.find(c => c._id === id);
    setPendingDelete({
      id,
      title: conversation?.title || 'this chat',
    });
  };

  const confirmDeleteConversation = async () => {
    if (!pendingDelete) return;

    const { id } = pendingDelete;

    try {
      setIsDeletingChat(true);
      await api.delete(`/chat/conversations/${id}`);
      const remaining = conversations.filter(c => c._id !== id);

      if (id === activeConversationId) {
        if (remaining.length > 0) {
          setActiveConversationId(remaining[0]._id);
        } else {
          const response = await api.post('/chat/conversations', { title: 'New Chat' });
          if (response.data?.success && response.data?.data?.conversation) {
            const newConv = response.data.data.conversation;
            setConversations([newConv]);
            setActiveConversationId(newConv._id);
            setMessages([]);
            setPendingDelete(null);
            return;
          }
        }
      }

      setConversations(remaining);
      setPendingDelete(null);
    } catch (err: any) {
      setApiError(err.message || 'Failed to delete chat.');
      setPendingDelete(null);
    } finally {
      setIsDeletingChat(false);
    }
  };

  const fetchHistory = async (conversationId: string) => {
    try {
      const response = await api.get(`/chat/conversations/${conversationId}/history`);
      if (response.data?.success && response.data?.data?.messages) {
        const normalized = response.data.data.messages.map(normalizeMessage);
        setMessages(normalized);
        const pending = collectPendingBlocksFromMessages(normalized);
        setSessionBlocks(pending);
        if (pending.length > 0) {
          setPreviewTab('session');
        }
      } else {
        setMessages([]);
        setSessionBlocks([]);
      }
    } catch (err: any) {
      console.warn('Failed to load chat history:', err.message || err);
      setApiError(err.message || 'Failed to load chat history.');
    }
  };

  const fetchTimeline = async () => {
    try {
      setLoadingTimeline(true);
      const response = await api.get('/schedule/today');
      if (response.data?.success && response.data?.data?.blocks) {
        setTimelineBlocks(response.data.data.blocks);
        if (response.data.data.date) {
          setTimelineDate(response.data.data.date);
        }
      }
    } catch (err: any) {
      console.warn('Failed to load timeline:', err.message || err);
    } finally {
      setLoadingTimeline(false);
    }
  };

  const pushBlocksToSidebar = (blocks: ScheduleBlock[], pending: boolean) => {
    if (!blocks.length) return;
    const prepared = toSidebarBlocks(blocks, { pending });
    setSessionBlocks((prev) => mergeSidebarBlocks(prev, prepared));

    const today = timelineDate;
    const anyForToday = today ? prepared.some((b) => b.date === today) : false;
    if (anyForToday) setPreviewTab('today');
    else setHasUnseenBlocks(true);
  };

  const handleCompleteBlock = async (id: string) => {
    try {
      await api.patch(`/schedule/block/${id}/complete`);
      fetchTimeline();
      setSessionBlocks(prev => 
        prev.map(b => b._id === id ? { ...b, status: 'completed' } : b)
      );
      success('Block completed');
    } catch (err: any) {
      toastError('Could not complete block', err.message);
    }
  };

  const handleDeleteBlock = async () => {
    if (!pendingBlockDelete) return;
    setIsDeletingBlock(true);
    try {
      await api.delete(`/schedule/block/${pendingBlockDelete}`);
      fetchTimeline();
      setSessionBlocks(prev => prev.filter(b => b._id !== pendingBlockDelete));
      success('Block removed');
      setPendingBlockDelete(null);
    } catch (err: any) {
      toastError('Could not delete block', err.message);
    } finally {
      setIsDeletingBlock(false);
    }
  };

  const handleUndoTask = async (taskId: string) => {
    setUndoingTaskId(taskId);
    setApiError(null);
    try {
      // Prefer rejecting the chat proposal so Confirm schedule is cleared server-side
      const sourceMsg = messages.find(
        (msg) =>
          msg.role === 'assistant' &&
          (msg.task?._id === taskId ||
            String(msg.pendingSchedule?.taskId || '') === String(taskId) ||
            msg.tasks?.some((t) => t._id === taskId))
      );

      // An older card can outlive its task's first version. Undo deletes, so
      // refuse once the task has been moved, renamed, completed or otherwise changed.
      const card =
        sourceMsg?.tasks?.find((t) => t._id === taskId) ||
        (sourceMsg?.task?._id === taskId ? sourceMsg.task : undefined);
      if (card) {
        const current = (await api.get(`/tasks/${taskId}`)).data.data.task;
        const fields = ['title', 'deadlineDate', 'deadlineTime', 'estimatedMinutes', 'priority', 'status'] as const;
        if (fields.some((f) => (current[f] ?? null) !== (card[f] ?? null))) {
          toastError('Not undone', 'This task has changed since it was added, so it was kept.');
          return;
        }
      }
      const messageId = sourceMsg ? getConfirmMessageId(sourceMsg) : undefined;
      const hasPendingProposal =
        !!sourceMsg &&
        (needsScheduleConfirm(sourceMsg) ||
          sourceMsg.pendingSchedule?.status === 'pending');

      if (activeConversationId && messageId && hasPendingProposal) {
        const response = await api.post('/chat/confirm-schedule', {
          conversationId: String(activeConversationId),
          messageId: String(messageId),
          action: 'reject',
          deleteTask: true,
          userMessage: 'Undo create',
        });
        if (response.data?.success && response.data?.data?.assistantMessage) {
          appendAssistantResponse({
            assistantMessage: response.data.data.assistantMessage,
            assistantMessageId: response.data.data.assistantMessageId,
            pendingSchedule: null,
            pendingScheduleConfirmation: false,
          });
        }
      } else {
        await api.delete(`/tasks/${taskId}`);
      }

      setMessages((prev) => prev.map((msg) => clearProposalForTask(msg, taskId)));
      setSessionBlocks((prev) =>
        prev.filter((b) => !(b.isPending && String(b.taskId) === String(taskId)))
      );
      fetchTimeline();
      success('Task undone', 'Removed the task and cleared the proposed schedule.');
    } catch (err: any) {
      toastError('Could not undo task', err.message);
    } finally {
      setUndoingTaskId(null);
    }
  };

  const scrollToBottom = () => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  const handleSend = async (textToSend: string) => {
    if (!textToSend.trim() || !activeConversationId) return;

    const userMsg: ChatMessage = { role: 'user', content: textToSend };
    setMessages(prev => [...prev, userMsg]);
    setInputValue('');
    setIsSending(true);
    setApiError(null);

    try {
      const response = await api.post('/chat/message', {
        content: textToSend,
        conversationId: activeConversationId,
      });
      if (response.data?.success && response.data?.data) {
        appendAssistantResponse(response.data.data);
      }
    } catch (err: any) {
      setApiError(err.message || 'Something went wrong. Please try again.');
    } finally {
      setIsSending(false);
    }
  };

  const appendAssistantResponse = (data: {
    assistantMessage: ChatMessage | { content: string; _id?: string; pendingSchedule?: PendingSchedule | null; quickActions?: ChatMessage['quickActions'] };
    assistantMessageId?: string;
    task?: Task | null;
    tasks?: Task[];
    scheduleBlocks?: ScheduleBlock[];
    suggestedSlots?: ChatMessage['suggestedSlots'];
    warning?: string | null;
    needsConfirmation?: boolean;
    pendingScheduleConfirmation?: boolean;
    pendingSchedule?: PendingSchedule | null;
    conversation?: Conversation;
    actionTaken?: string;
    quickActions?: ChatMessage['quickActions'];
  }) => {
    const {
      assistantMessage,
      assistantMessageId,
      task,
      tasks,
      scheduleBlocks,
      suggestedSlots,
      warning,
      needsConfirmation,
      pendingScheduleConfirmation,
      pendingSchedule,
      conversation,
      actionTaken,
      quickActions,
    } = data;

    const messageId =
      assistantMessageId ??
      extractMessageId(assistantMessage) ??
      extractMessageId(data);

    const assistantMsg: ChatMessage = normalizeMessage({
      _id: messageId,
      role: 'assistant',
      content:
        typeof assistantMessage === 'string'
          ? assistantMessage
          : assistantMessage.content,
      parsedIntent: (assistantMessage as ChatMessage)?.parsedIntent,
      actionTaken: actionTaken ?? (assistantMessage as ChatMessage)?.actionTaken,
      needsConfirmation: needsConfirmation ?? (assistantMessage as ChatMessage)?.needsConfirmation,
      suggestedSlots: suggestedSlots ?? (assistantMessage as ChatMessage)?.suggestedSlots,
      pendingSchedule: pendingSchedule ?? (assistantMessage as ChatMessage)?.pendingSchedule,
      pendingScheduleConfirmation:
        pendingScheduleConfirmation ??
        (assistantMessage as ChatMessage)?.pendingScheduleConfirmation,
      quickActions:
        quickActions ??
        (assistantMessage as ChatMessage)?.quickActions ??
        [],
      task,
      tasks,
      scheduleBlocks,
      warning,
    });

    setMessages(prev => [...prev, assistantMsg]);

    if (conversation) {
      setConversations(prev => {
        const updated = prev.map(c =>
          c._id === conversation._id ? { ...c, ...conversation } : c
        );
        const active = updated.find(c => c._id === conversation._id);
        const rest = updated.filter(c => c._id !== conversation._id);
        return active ? [active, ...rest] : updated;
      });
    } else {
      fetchConversations();
    }

    if (scheduleBlocks && scheduleBlocks.length > 0) {
      pushBlocksToSidebar(
        scheduleBlocks,
        Boolean(assistantMsg.pendingScheduleConfirmation)
      );
    }

    fetchTimeline();
  };

  const handlePriorityChange = async (taskId: string, priority: TaskPriority) => {
    if (!taskId) return;
    setUpdatingPriorityId(taskId);
    try {
      await api.put(`/tasks/${taskId}`, { priority });
      setMessages((prev) =>
        prev.map((msg) => {
          if (msg.task?._id === taskId) {
            return { ...msg, task: { ...msg.task, priority } };
          }
          if (msg.tasks?.some((t) => t._id === taskId)) {
            return {
              ...msg,
              tasks: msg.tasks.map((t) =>
                t._id === taskId ? { ...t, priority } : t
              ),
            };
          }
          return msg;
        })
      );
      success(`Priority set to ${priority}`);
    } catch (err: any) {
      toastError('Could not update priority', err.message);
    } finally {
      setUpdatingPriorityId(null);
    }
  };

  const handleConfirmSchedule = async (
    messageId: string | undefined,
    action: 'confirm' | 'reject',
    slotIndex?: number,
    deleteTask = false
  ) => {
    if (!activeConversationId || !messageId) {
      setApiError('Could not confirm: message reference is missing. Try replying "confirm" in chat.');
      return;
    }

    setConfirmingScheduleId(messageId);
    setApiError(null);

    try {
      const label =
        action === 'confirm'
          ? slotIndex !== undefined
            ? `Confirm option ${slotIndex + 1}`
            : 'Confirm schedule'
          : deleteTask
            ? "Don't create task"
            : 'Not now';

      const response = await api.post('/chat/confirm-schedule', {
        conversationId: String(activeConversationId),
        messageId: String(messageId),
        action,
        slotIndex,
        deleteTask,
        userMessage: label,
      });

      if (response.data?.success && response.data?.data) {
        const taskDeleted = Boolean(response.data.data.taskDeleted);
        const resolvedStatus = action === 'confirm' ? 'confirmed' : 'rejected';
        const sourceMsg = messages.find((m) => m._id === messageId);
        const relatedTaskId =
          sourceMsg?.task?._id || sourceMsg?.pendingSchedule?.taskId || null;

        setMessages((prev) =>
          prev.map((msg) => {
            if (taskDeleted && relatedTaskId) {
              return clearProposalForTask(msg, String(relatedTaskId));
            }
            if (msg._id !== messageId) return msg;
            return normalizeMessage({
              ...msg,
              task: taskDeleted ? null : msg.task,
              tasks: taskDeleted ? [] : msg.tasks,
              suggestedSlots: [],
              pendingSchedule: msg.pendingSchedule
                ? {
                    ...msg.pendingSchedule,
                    status: resolvedStatus,
                    taskId: taskDeleted ? null : msg.pendingSchedule.taskId,
                  }
                : msg.pendingSchedule,
              pendingScheduleConfirmation: false,
              needsConfirmation: false,
              scheduleBlocks: [],
            });
          })
        );

        setSessionBlocks((prev) =>
          prev.filter((b) => {
            if (!b.isPending) return true;
            if (relatedTaskId && String(b.taskId) === String(relatedTaskId)) return false;
            if (messageId && String(b._id).includes(messageId)) return false;
            return true;
          })
        );

        appendAssistantResponse({
          assistantMessage: response.data.data.assistantMessage,
          assistantMessageId: response.data.data.assistantMessageId,
          task: response.data.data.task,
          scheduleBlocks: action === 'confirm' ? response.data.data.scheduleBlocks : [],
          pendingSchedule: null,
          pendingScheduleConfirmation: false,
        });

        if (action === 'confirm') {
          fetchTimeline();
        }
      }
    } catch (err: any) {
      const message = err.message || 'Could not update the schedule.';
      // Proposal already cleared (e.g. after Undo create) — hide stale Confirm UI
      if (/no pending schedule/i.test(message)) {
        setMessages((prev) =>
          prev.map((msg) =>
            msg._id === messageId
              ? normalizeMessage({
                  ...msg,
                  suggestedSlots: [],
                  scheduleBlocks: [],
                  needsConfirmation: false,
                  pendingScheduleConfirmation: false,
                  pendingSchedule: msg.pendingSchedule
                    ? { ...msg.pendingSchedule, status: 'rejected', taskId: null }
                    : null,
                })
              : msg
          )
        );
        setSessionBlocks((prev) =>
          prev.filter((b) => !(b.isPending && messageId && String(b._id).includes(messageId)))
        );
        setApiError(null);
      } else {
        setApiError(message);
      }
    } finally {
      setConfirmingScheduleId(null);
    }
  };

  const handleConfirmTask = async (
    messageId: string | undefined,
    action: 'confirm' | 'reject'
  ) => {
    if (!activeConversationId || !messageId) {
      setApiError('Could not update the task: message reference is missing.');
      return;
    }

    const sourceMsg = messages.find((m) => m._id === messageId);
    const taskIds = sourceMsg ? collectTaskIdsFromMessage(sourceMsg) : [];

    setConfirmingTaskId(messageId);
    setApiError(null);

    try {
      const label = action === 'confirm' ? 'Yes, create it' : "No, don't create";

      const response = await api.post('/chat/confirm-task', {
        conversationId: activeConversationId,
        messageId,
        action,
        taskIds,
        userMessage: label,
      });

      if (response.data?.success && response.data?.data) {
        const taskDeleted = Boolean(response.data.data.taskDeleted);

        setMessages((prev) =>
          prev.map((msg) => {
            if (taskDeleted && taskIds.length > 0) {
              return taskIds.reduce(
                (current, id) => clearProposalForTask(current, id),
                msg
              );
            }
            if (msg._id !== messageId) return msg;
            return normalizeMessage({
              ...msg,
              needsConfirmation: false,
              task: taskDeleted ? null : msg.task,
              tasks: taskDeleted ? [] : msg.tasks,
              pendingSchedule:
                taskDeleted && msg.pendingSchedule
                  ? { ...msg.pendingSchedule, status: 'rejected', taskId: null }
                  : msg.pendingSchedule,
              pendingScheduleConfirmation: taskDeleted
                ? false
                : msg.pendingScheduleConfirmation,
              scheduleBlocks: taskDeleted ? [] : msg.scheduleBlocks,
            });
          })
        );

        if (taskDeleted) {
          setSessionBlocks((prev) =>
            prev.filter((b) => {
              if (!b.isPending) return true;
              if (taskIds.some((id) => String(b.taskId) === String(id))) return false;
              if (messageId && String(b._id).includes(messageId)) return false;
              return true;
            })
          );
        }

        appendAssistantResponse({
          assistantMessage: response.data.data.assistantMessage,
          assistantMessageId: response.data.data.assistantMessageId,
          task: response.data.data.task,
          tasks: response.data.data.tasks,
          pendingSchedule: null,
          pendingScheduleConfirmation: false,
          needsConfirmation: false,
        });
      }
    } catch (err: any) {
      setApiError(err.message || 'Could not update the task.');
    } finally {
      setConfirmingTaskId(null);
    }
  };

  const pendingTodayBlocks = sessionBlocks.filter(
    (b) => b.isPending && timelineDate && b.date === timelineDate
  );
  const activeSidebarBlocks =
    previewTab === 'today'
      ? mergeSidebarBlocks(timelineBlocks, pendingTodayBlocks)
      : sessionBlocks;
  const activeConversation = conversations.find(c => c._id === activeConversationId);

  if (loadingConversations) {
    return (
      <DashboardLayout noPadding>
        <div className="flex h-full min-h-[calc(100vh-56px)] md:min-h-screen items-center justify-center bg-slate-50">
          <div className="text-center space-y-4">
            <Loader2 className="h-8 w-8 animate-spin text-blue-600 mx-auto" />
            <p className="text-slate-500 text-sm">Loading your chats...</p>
          </div>
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout noPadding>
      <ConfirmDialog
        open={!!pendingDelete}
        title="Delete this chat?"
        description={
          pendingDelete
            ? `You are about to permanently delete "${pendingDelete.title}".`
            : ''
        }
        consequences={[
          'All messages in this conversation will be removed.',
          'This action cannot be undone.',
          'Tasks or schedule blocks created from this chat will remain in your workspace.',
        ]}
        confirmLabel="Delete chat"
        cancelLabel="Keep chat"
        loading={isDeletingChat}
        onConfirm={confirmDeleteConversation}
        onCancel={() => !isDeletingChat && setPendingDelete(null)}
      />

      <ConfirmDialog
        open={Boolean(pendingBlockDelete)}
        title="Remove this schedule block?"
        description="The time block will be deleted from your calendar. The related task will stay."
        confirmLabel="Remove block"
        loading={isDeletingBlock}
        onConfirm={handleDeleteBlock}
        onCancel={() => !isDeletingBlock && setPendingBlockDelete(null)}
      />

      <div className="flex h-full min-h-[calc(100vh-56px)] md:min-h-screen relative bg-slate-50/40 overflow-hidden">
        
        {/* CONVERSATION SIDEBAR */}
        <AnimatePresence>
          {showConvSidebar && (
            <motion.div
              initial={{ width: 0, opacity: 0 }}
              animate={{ width: 260, opacity: 1 }}
              exit={{ width: 0, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 300, damping: 30 }}
              className="hidden md:flex w-[260px] shrink-0 flex-col bg-white border-r border-slate-200 h-[calc(100vh-56px)] md:h-screen overflow-hidden z-20"
            >
              <div className="p-4 border-b border-slate-200/80">
                <button
                  onClick={handleNewChat}
                  className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded-xl shadow-sm shadow-blue-500/20 transition-all cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                  New Chat
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
                {conversations.length === 0 ? (
                  <div className="px-3 py-8 text-center">
                    <MessageSquare className="h-8 w-8 text-slate-200 mx-auto mb-2" />
                    <p className="text-xs text-slate-400">No chats yet</p>
                  </div>
                ) : (
                  conversations.map((conv) => (
                    <div
                      key={conv._id}
                      onClick={() => handleSelectConversation(conv._id)}
                      className={`group w-full flex items-start gap-2.5 px-3 py-2.5 rounded-xl text-left transition-all cursor-pointer ${
                        conv._id === activeConversationId
                          ? 'bg-blue-50 border border-blue-200/60'
                          : 'hover:bg-slate-50 border border-transparent'
                      }`}
                    >
                      <MessageSquare className={`h-4 w-4 shrink-0 mt-0.5 ${
                        conv._id === activeConversationId ? 'text-blue-600' : 'text-slate-400'
                      }`} />
                      <div className="flex-1 min-w-0">
                        <p className={`text-xs font-semibold truncate ${
                          conv._id === activeConversationId ? 'text-blue-900' : 'text-slate-700'
                        }`}>
                          {conv.title}
                        </p>
                        {conv.updatedAt && (
                          <p className="text-[10px] text-slate-400 mt-0.5">
                            {formatDistanceToNow(new Date(conv.updatedAt), { addSuffix: true })}
                          </p>
                        )}
                      </div>
                      <button
                        onClick={(e) => handleDeleteConversation(conv._id, e)}
                        className="opacity-0 group-hover:opacity-100 p-1 rounded-lg hover:bg-red-50 text-slate-400 hover:text-red-500 transition-all shrink-0 cursor-pointer"
                        title="Delete chat"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* LEFT COLUMN: Main Chat Assistant Interface */}
        <div className="flex-1 flex flex-col min-w-0 h-full relative p-4 md:p-6 bg-slate-50 bg-[radial-gradient(var(--dot,#e2e8f0)_1px,transparent_1px)] [background-size:24px_24px] overflow-hidden border-r border-slate-200/80">
          
          {/* Ambient background glows around the chat box */}
          <div className="absolute top-[10%] left-[20%] w-[300px] h-[300px] rounded-full bg-blue-100/20 blur-[100px] pointer-events-none z-0" />
          <div className="absolute bottom-[15%] right-[20%] w-[300px] h-[300px] rounded-full bg-indigo-100/20 blur-[100px] pointer-events-none z-0" />

          {/* Chat Box Container Card (Barrier) */}
          <div className="flex-1 flex flex-col w-full max-w-5xl mx-auto bg-white border border-slate-200 shadow-luxury rounded-2xl md:rounded-3xl overflow-hidden relative z-10">
          
          {/* Sticky Chat Header */}
          <div className="sticky top-0 bg-white/80 backdrop-blur-md border-b border-slate-200/60 px-6 py-3.5 flex items-center justify-between z-10 shadow-sm">
            <div className="flex items-center gap-3 min-w-0">
              <button
                onClick={() => setShowConvSidebar(!showConvSidebar)}
                className="hidden md:flex p-2 rounded-xl border border-slate-200 text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-all cursor-pointer shrink-0"
                title={showConvSidebar ? 'Hide chat history' : 'Show chat history'}
              >
                {showConvSidebar ? <PanelLeftClose className="h-4 w-4" /> : <PanelLeft className="h-4 w-4" />}
              </button>
              <div className="relative shrink-0">
                <div className="h-9 w-9">
                  <Logo className="h-full w-full" />
                </div>
                <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-emerald-500 border-2 border-white animate-pulse" />
              </div>
              <div className="min-w-0">
                <h2 className="font-sans font-bold text-sm text-slate-900 leading-none truncate">
                  {activeConversation?.title || 'Schedule Companion'}
                </h2>
                <span className="text-[10px] text-blue-600 font-semibold tracking-wider uppercase mt-1 block">AI Scheduling Assistant</span>
              </div>
            </div>
            
            <div className="flex items-center gap-2 shrink-0">
              {/* Mobile: new chat + conversation picker */}
              <button
                onClick={handleNewChat}
                className="md:hidden p-2 rounded-xl border border-blue-200 text-blue-600 hover:bg-blue-50 transition-all cursor-pointer"
                title="New chat"
              >
                <Plus className="h-4 w-4" />
              </button>
              {conversations.length > 1 && (
                <select
                  value={activeConversationId || ''}
                  onChange={(e) => handleSelectConversation(e.target.value)}
                  className="md:hidden text-xs border border-slate-200 rounded-xl px-2 py-1.5 bg-white text-slate-700 max-w-[120px] truncate"
                >
                  {conversations.map(c => (
                    <option key={c._id} value={c._id}>{c.title}</option>
                  ))}
                </select>
              )}
              {activeConversationId && (
                <button
                  onClick={(e) => handleDeleteConversation(activeConversationId, e)}
                  className="md:hidden p-2 rounded-xl border border-slate-200 text-slate-400 hover:text-red-500 hover:border-red-200 hover:bg-red-50 transition-all cursor-pointer"
                  title="Delete chat"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            
            {/* Toggle Preview button */}
            <button
              onClick={() => setShowSidebar(!showSidebar)}
              className={`p-2 rounded-xl border transition-all duration-200 flex items-center gap-1.5 text-xs font-semibold shadow-sm cursor-pointer ${
                showSidebar
                  ? 'border-slate-200 text-slate-500 hover:text-slate-800 hover:bg-slate-100 bg-white'
                  : 'border-blue-200 text-blue-600 hover:bg-blue-50 bg-blue-50/30'
              }`}
              title={showSidebar ? "Hide Timeline Preview" : "Show Timeline Preview"}
            >
              <PanelRight className={`h-4 w-4 ${!showSidebar ? 'text-blue-600' : ''}`} />
              <span className="hidden sm:inline">{showSidebar ? 'Hide Preview' : 'Show Preview'}</span>
            </button>
            </div>
          </div>

          {/* Chat Messages Area */}
          <div 
            ref={scrollContainerRef}
            onScroll={handleScroll}
            className="flex-1 overflow-y-auto"
          >
            {/* Empty State — Premium centered welcome */}
            {messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center px-4 py-16">
                <div className="max-w-lg w-full text-center space-y-6">
                  {/* Animated icon */}
                  <motion.div 
                    initial={{ scale: 0.8, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{ duration: 0.5, ease: 'easeOut' }}
                    className="mx-auto h-16 w-16 rounded-2xl bg-gradient-to-br from-blue-600/10 to-indigo-600/20 border border-blue-500/20 flex items-center justify-center shadow-sm"
                  >
                    <Sparkles className="h-7 w-7 text-blue-600" />
                  </motion.div>
                  
                  <motion.div 
                    initial={{ y: 15, opacity: 0 }}
                    animate={{ y: 0, opacity: 1 }}
                    transition={{ delay: 0.15, duration: 0.5 }}
                    className="space-y-3"
                  >
                    <h3 className="font-sans text-3xl font-extrabold tracking-tight text-slate-900">
                      Your schedule,<br />
                      <span className="text-blue-600">our responsibility.</span>
                    </h3>
                    <p className="text-sm text-slate-500 leading-relaxed max-w-sm mx-auto">
                      Describe what you need to do. I will turn it into a clear, structured task and schedule blocks for you.
                    </p>
                  </motion.div>

                  {/* Connection/API error status card */}
                  {apiError && (
                    <motion.div 
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="p-3.5 bg-red-50 border border-red-150 text-[11px] text-red-800 rounded-2xl flex items-center justify-center gap-2 max-w-sm mx-auto shadow-sm"
                    >
                      <AlertCircle className="h-4 w-4 shrink-0 text-red-500" />
                      <span className="font-medium text-left">{apiError}</span>
                    </motion.div>
                  )}

                  {/* Suggestion cards — 2×2 grid */}
                  <motion.div 
                    initial={{ y: 20, opacity: 0 }}
                    animate={{ y: 0, opacity: 1 }}
                    transition={{ delay: 0.3, duration: 0.5 }}
                    className="grid grid-cols-2 gap-3 max-w-md mx-auto"
                  >
                    {SUGGESTIONS.map((chip) => {
                      const Icon = chip.icon;
                      return (
                        <button
                          key={chip.label}
                          onClick={() => handleSend(chip.label)}
                          className="group p-4 bg-white hover:bg-slate-100 border border-slate-200 hover:border-blue-500/30 rounded-2xl text-left transition-all duration-200 shadow-sm hover:shadow space-y-2 transform hover:-translate-y-0.5 cursor-pointer"
                        >
                          <Icon className="h-4.5 w-4.5 text-blue-500/70 group-hover:text-blue-600 transition-colors" />
                          <p className="text-xs font-semibold text-slate-900 leading-snug">{chip.label}</p>
                        </button>
                      );
                    })}
                  </motion.div>
                </div>
              </div>
            ) : (
              /* Message Thread */
              <div className="w-full px-4 md:px-8 py-6 space-y-3">
                {messages.map((msg, index) => {
                  const isUser = msg.role === 'user';
                  const confirmMessageId = getConfirmMessageId(msg);
                  const showScheduleConfirm = needsScheduleConfirm(msg) && !!confirmMessageId;
                  const showTaskConfirm =
                    !isUser &&
                    !!confirmMessageId &&
                    Boolean(msg.needsConfirmation && hasSuggestedTask(msg));
                  const isSlotProposal =
                    msg.pendingSchedule?.kind === 'slot' ||
                    (!!msg.suggestedSlots?.length &&
                      showScheduleConfirm &&
                      !(msg.scheduleBlocks && msg.scheduleBlocks.length > 0));
                  const showQuickActions =
                    !isUser &&
                    !isSending &&
                    index === messages.length - 1 &&
                    Array.isArray(msg.quickActions) &&
                    msg.quickActions.length > 0;
                  return (
                    <motion.div
                      key={index}
                      initial={{ opacity: 0, y: 12 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.25 }}
                      className={`flex w-full py-2 ${isUser ? 'justify-end' : 'justify-start'}`}
                    >
                      {isUser ? (
                        /* User Bubble on the Right */
                        <div className="max-w-[88%] md:max-w-[85%] flex flex-col items-end">
                          <div className="bg-blue-600 text-white px-5 py-3.5 rounded-2xl rounded-tr-xs shadow-md text-sm leading-relaxed whitespace-pre-wrap font-normal hover:shadow-lg transition-all duration-200">
                            {msg.content}
                          </div>
                        </div>
                      ) : (
                        /* Assistant Bubble on the Left */
                        <div className="max-w-[92%] md:max-w-[88%] flex gap-3.5 items-start">
                          <div className="flex-1 space-y-3">
                            <div className="flex flex-col items-start">
                              <div className="bg-white border border-slate-200/80 text-slate-900 px-5 py-4 rounded-2xl rounded-tl-xs shadow-sm text-sm leading-relaxed whitespace-pre-wrap relative overflow-hidden">
                                {/* Vertical Brand Accent Strip */}
                                <div className="absolute top-0 left-0 w-1 h-full bg-gradient-to-b from-blue-600 to-indigo-600" />
                                <div className="pl-1.5">
                                  {msg.content}
                                </div>
                              </div>
                              {isAdmin && msg.parsedIntent?.logId && (
                                <WrongAnswerButton logId={msg.parsedIntent.logId} />
                              )}
                            </div>

                            {/* Low-confidence confirmation */}
                            {msg.needsConfirmation && (
                              <div className="p-3.5 bg-blue-50 border border-blue-100 text-[11px] text-blue-800 rounded-xl flex items-start gap-2.5 max-w-2xl shadow-sm">
                                <Info className="h-4 w-4 shrink-0 text-blue-600 mt-0.5" />
                                <span>I&apos;m not fully sure I understood. Please confirm or decline the suggested task below.</span>
                              </div>
                            )}

                            {showTaskConfirm && (
                              <div className="flex flex-col sm:flex-row gap-2 max-w-2xl">
                                <button
                                  type="button"
                                  onClick={() => handleConfirmTask(confirmMessageId, 'confirm')}
                                  disabled={confirmingTaskId === confirmMessageId}
                                  className="flex-1 px-4 py-3 rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 disabled:opacity-50 transition-colors cursor-pointer shadow-sm"
                                >
                                  {confirmingTaskId === confirmMessageId ? 'Saving...' : 'Yes, create it'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleConfirmTask(confirmMessageId, 'reject')}
                                  disabled={confirmingTaskId === confirmMessageId}
                                  className="px-4 py-3 rounded-xl border border-slate-200 bg-white text-slate-600 text-xs font-semibold hover:bg-slate-50 disabled:opacity-50 transition-colors cursor-pointer shadow-sm"
                                >
                                  No, don&apos;t create
                                </button>
                              </div>
                            )}

                            {/* Clarify quick actions (e.g. Skip duration) */}
                            {showQuickActions && (
                              <div className="flex flex-wrap gap-2 max-w-2xl">
                                {msg.quickActions!.map((action) => (
                                  <button
                                    key={action.id}
                                    type="button"
                                    onClick={() => handleSend(action.message)}
                                    disabled={isSending}
                                    className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 hover:border-slate-300 disabled:opacity-50 transition-colors cursor-pointer shadow-sm"
                                  >
                                    {action.label}
                                  </button>
                                ))}
                              </div>
                            )}

                            {/* Warning Callout */}
                            {msg.warning && (
                              <div className="p-3.5 bg-amber-50 border border-amber-150 text-[11px] text-amber-800 rounded-xl flex items-center gap-2.5 max-w-2xl shadow-sm">
                                <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" />
                                <span>{msg.warning}</span>
                              </div>
                            )}

                            {/* Schedule confirmation prompt */}
                            {showScheduleConfirm && (
                              <div className="p-3.5 bg-emerald-50 border border-emerald-100 text-[11px] text-emerald-800 rounded-xl flex items-start gap-2.5 max-w-2xl shadow-sm">
                                <CheckCircle className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" />
                                <span>Review the proposed schedule below and confirm when it looks right.</span>
                              </div>
                            )}

                            {/* Standalone confirm actions for proposed block schedules */}
                            {showScheduleConfirm && !isSlotProposal && (
                              <div className="flex flex-col gap-2 max-w-2xl">
                                <div className="flex gap-2">
                                  <button
                                    type="button"
                                    onClick={() => handleConfirmSchedule(confirmMessageId, 'confirm')}
                                    disabled={confirmingScheduleId === confirmMessageId}
                                    className="flex-1 px-4 py-3 rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 disabled:opacity-50 transition-colors cursor-pointer shadow-sm"
                                  >
                                    {confirmingScheduleId === confirmMessageId ? 'Confirming...' : 'Confirm schedule'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleConfirmSchedule(confirmMessageId, 'reject')}
                                    disabled={confirmingScheduleId === confirmMessageId}
                                    className="px-4 py-3 rounded-xl border border-slate-200 bg-white text-slate-600 text-xs font-semibold hover:bg-slate-50 disabled:opacity-50 transition-colors cursor-pointer shadow-sm"
                                  >
                                    Not now
                                  </button>
                                </div>
                                {hasSuggestedTask(msg) && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleConfirmSchedule(confirmMessageId, 'reject', undefined, true)
                                    }
                                    disabled={confirmingScheduleId === confirmMessageId}
                                    className="px-4 py-2.5 rounded-xl border border-red-100 bg-red-50 text-red-700 text-xs font-semibold hover:bg-red-100 disabled:opacity-50 transition-colors cursor-pointer shadow-sm"
                                  >
                                    Don&apos;t create task
                                  </button>
                                )}
                              </div>
                            )}

                            {/* Suggested time slots */}
                            {shouldShowSuggestedSlots(msg) && (
                              <motion.div
                                initial={{ opacity: 0, y: 8 }}
                                animate={{ opacity: 1, y: 0 }}
                                className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm max-w-2xl space-y-2"
                              >
                                <span className="text-[9px] font-bold text-slate-500 uppercase tracking-widest">Suggested Times</span>
                                <div className="space-y-2">
                                  {(msg.suggestedSlots ?? []).map((slot, sIdx) => (
                                    <div key={sIdx} className="flex items-center justify-between gap-3 bg-slate-50 border border-slate-100 p-3 rounded-xl text-[11px]">
                                      <div className="flex items-center gap-2.5 min-w-0">
                                        <span className="h-5 w-5 rounded-full bg-blue-100 text-blue-700 text-[10px] font-bold flex items-center justify-center shrink-0">{sIdx + 1}</span>
                                        <div className="min-w-0">
                                          <p className="font-medium text-slate-800">{slot.title}</p>
                                          <p className="text-slate-500 flex items-center gap-1 mt-0.5">
                                            <Clock className="h-3 w-3" /> {slot.date}{formatBlockTime(slot) ? ` · ${formatBlockTime(slot)}` : ''}
                                          </p>
                                        </div>
                                      </div>
                                      {showScheduleConfirm && isSlotProposal && (
                                        <button
                                          type="button"
                                          onClick={() => handleConfirmSchedule(confirmMessageId, 'confirm', sIdx)}
                                          disabled={confirmingScheduleId === confirmMessageId}
                                          className="shrink-0 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-[10px] font-semibold hover:bg-blue-700 disabled:opacity-50 transition-colors cursor-pointer"
                                        >
                                          {confirmingScheduleId === confirmMessageId ? 'Booking...' : 'Confirm'}
                                        </button>
                                      )}
                                    </div>
                                  ))}
                                </div>
                                {showScheduleConfirm && isSlotProposal && (
                                  <button
                                    type="button"
                                    onClick={() => handleConfirmSchedule(confirmMessageId, 'reject')}
                                    disabled={confirmingScheduleId === confirmMessageId}
                                    className="w-full mt-1 px-3 py-2 rounded-xl border border-slate-200 text-slate-600 text-[10px] font-semibold hover:bg-slate-50 disabled:opacity-50 transition-colors cursor-pointer"
                                  >
                                    Not now
                                  </button>
                                )}
                              </motion.div>
                            )}

                            {/* Task & Schedule Card in Bubble */}
                            {shouldShowScheduleCard(msg) && (
                              <motion.div 
                                initial={{ opacity: 0, y: 12 }}
                                animate={{ opacity: 1, y: 0 }}
                                transition={{ delay: 0.1, type: 'spring', stiffness: 300, damping: 25 }}
                                className="bg-slate-900 border border-slate-800 text-white rounded-2xl p-5 shadow-xl space-y-4 text-xs max-w-2xl relative overflow-hidden"
                              >
                                {/* Glowing top border line */}
                                <div className="absolute top-0 left-0 right-0 h-[1px] bg-gradient-to-r from-blue-500/10 via-blue-500/40 to-indigo-500/10" />

                                <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                                  <div className="flex items-center gap-2.5">
                                    <div className="h-7 w-7 rounded-lg bg-blue-500/10 flex items-center justify-center border border-blue-500/20">
                                      <Calendar className="h-4 w-4 text-blue-400" />
                                    </div>
                                    <div>
                                      <span className="font-sans font-bold text-xs text-white">
                                        {showScheduleConfirm && !isSlotProposal
                                          ? 'Proposed Schedule'
                                          : msg.tasks && msg.tasks.length > 1
                                            ? `${msg.tasks.length} Tasks Created`
                                            : 'Generated Plan'}
                                      </span>
                                      <p className="text-[9px] text-slate-400 leading-none mt-0.5">
                                        {showScheduleConfirm && !isSlotProposal
                                          ? 'Waiting for your confirmation'
                                          : msg.tasks && msg.tasks.length > 1
                                            ? 'Split from your message'
                                            : 'Automated Time Blocks'}
                                      </p>
                                    </div>
                                  </div>
                                  {!msg.tasks?.length && msg.task && (
                                    <PriorityPicker
                                      value={msg.task.priority || 'medium'}
                                      disabled={updatingPriorityId === msg.task._id}
                                      onChange={(priority) =>
                                        handlePriorityChange(msg.task!._id, priority)
                                      }
                                    />
                                  )}
                                </div>

                                {msg.tasks && msg.tasks.length > 0 ? (
                                  <div className="space-y-2.5">
                                    {msg.tasks.map((taskItem, tIdx) => (
                                      <div key={taskItem._id || tIdx} className="bg-slate-950 border border-slate-850 p-3.5 rounded-xl space-y-1">
                                        <div className="flex items-start justify-between gap-2">
                                          <h5 className="font-semibold text-sm text-white">{taskItem.title}</h5>
                                          <div className="flex items-center gap-2 shrink-0">
                                            <PriorityPicker
                                              compact
                                              value={taskItem.priority || 'medium'}
                                              disabled={updatingPriorityId === taskItem._id}
                                              onChange={(priority) =>
                                                handlePriorityChange(taskItem._id, priority)
                                              }
                                            />
                                            <span className="text-[9px] text-slate-500">#{tIdx + 1}</span>
                                          </div>
                                        </div>
                                        {taskItem.deadlineDate && (
                                          <p className="text-[10px] text-blue-450 flex items-center gap-1.5 font-medium">
                                            <Clock className="h-3.5 w-3.5 text-blue-450" /> Due: {taskItem.deadlineDate} {taskItem.deadlineTime || ''}
                                          </p>
                                        )}
                                        {taskItem._id && (
                                          <div className="flex flex-wrap gap-2 pt-1">
                                            <Link
                                              href={`/tasks?edit=${taskItem._id}`}
                                              className="inline-flex items-center gap-1 rounded-full border border-slate-700 px-2.5 py-1 text-[10px] font-semibold text-slate-300 hover:text-white"
                                            >
                                              <Pencil className="h-3 w-3" /> Edit
                                            </Link>
                                            <button
                                              type="button"
                                              disabled={undoingTaskId === taskItem._id}
                                              onClick={() => handleUndoTask(taskItem._id)}
                                              className="inline-flex items-center gap-1 rounded-full border border-slate-700 px-2.5 py-1 text-[10px] font-semibold text-slate-300 hover:text-white disabled:opacity-50 cursor-pointer"
                                            >
                                              <Undo2 className="h-3 w-3" /> Undo
                                            </button>
                                          </div>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                ) : msg.task && (
                                  <div className="space-y-1.5">
                                    <h5 className="font-semibold text-sm text-white">{msg.task.title}</h5>
                                    {msg.task.description && <p className="text-[11px] text-slate-400 leading-relaxed">{msg.task.description}</p>}
                                    {msg.task.deadlineDate && (
                                      <p className="text-[10px] text-blue-450 flex items-center gap-1.5 font-medium mt-1">
                                        <Clock className="h-3.5 w-3.5 text-blue-450" /> Due: {msg.task.deadlineDate} {msg.task.deadlineTime || ''}
                                      </p>
                                    )}
                                    <div className="flex flex-wrap gap-2 pt-2">
                                      <Link
                                        href={`/tasks?edit=${msg.task._id}`}
                                        className="inline-flex items-center gap-1.5 rounded-full border border-slate-700 bg-slate-950 px-3 py-1.5 text-[10px] font-semibold text-slate-200 hover:border-blue-500/40 hover:text-white"
                                      >
                                        <Pencil className="h-3 w-3" /> Edit task
                                      </Link>
                                      {canUndo(msg) && (
                                        <button
                                          type="button"
                                          disabled={undoingTaskId === msg.task._id}
                                          onClick={() => handleUndoTask(msg.task!._id)}
                                          className="inline-flex items-center gap-1.5 rounded-full border border-slate-700 bg-slate-950 px-3 py-1.5 text-[10px] font-semibold text-slate-200 hover:border-red-500/40 hover:text-white disabled:opacity-50 cursor-pointer"
                                        >
                                          <Undo2 className="h-3 w-3" />
                                          {undoingTaskId === msg.task._id ? 'Undoing…' : 'Undo create'}
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                )}

                                {msg.scheduleBlocks && msg.scheduleBlocks.length > 0 && (
                                  <div className="space-y-2.5 pt-1">
                                    <span className="text-[9px] font-bold text-slate-500 uppercase tracking-widest">
                                      {showScheduleConfirm && !isSlotProposal ? 'Proposed Blocks' : 'Planned Blocks'}
                                    </span>
                                    <div className="space-y-2">
                                      {msg.scheduleBlocks.map((block, bIdx) => (
                                        <div key={bIdx} className="bg-slate-950 border border-slate-850 p-3.5 rounded-xl flex items-center justify-between group/block hover:border-blue-500/20 transition-all">
                                          <div className="flex items-center gap-3">
                                            <div className="h-2 w-2 rounded-full bg-blue-500 group-hover/block:scale-125 transition-transform" />
                                            <div>
                                              <p className="font-medium text-[11px] text-slate-200 group-hover/block:text-blue-450 transition-colors">{block.title}</p>
                                              <p className="text-[10px] text-slate-450 flex items-center gap-1 mt-0.5">
                                                <Clock className="h-3 w-3" /> {formatBlockTime(block) || block.date}
                                              </p>
                                            </div>
                                          </div>
                                          <span className="text-[9px] text-blue-400 bg-blue-950/40 border border-blue-900/20 px-2.5 py-0.5 rounded-full font-semibold">
                                            {block.date}
                                          </span>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                )}
                              </motion.div>
                            )}
                          </div>
                        </div>
                      )}
                    </motion.div>
                  );
                })}

                {/* Typing Indicator */}
                <AnimatePresence>
                  {isSending && (
                    <motion.div 
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      className="flex justify-start py-2 gap-3"
                    >
                      <div className="flex items-center gap-2.5 px-4.5 py-3 bg-white border border-slate-200 rounded-2xl rounded-tl-xs shadow-sm">
                        <div className="flex gap-1">
                          <span className="h-2 w-2 rounded-full bg-blue-500/60 animate-bounce" style={{ animationDelay: '0ms' }} />
                          <span className="h-2 w-2 rounded-full bg-blue-500/60 animate-bounce" style={{ animationDelay: '150ms' }} />
                          <span className="h-2 w-2 rounded-full bg-blue-500/60 animate-bounce" style={{ animationDelay: '300ms' }} />
                        </div>
                        <span className="text-xs text-slate-500">thinking...</span>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* API Error */}
                {apiError && (
                  <div className="flex justify-start py-2 gap-3">
                    <div className="shrink-0 h-8.5 w-8.5" />
                    <div className="p-3.5 bg-red-50 border border-red-100 rounded-xl flex items-center gap-2 text-xs text-red-700 shadow-sm">
                      <AlertCircle className="h-4 w-4 shrink-0" />
                      <span>{apiError}</span>
                    </div>
                  </div>
                )}

                <div ref={chatEndRef} />
              </div>
            )}
          </div>

          {/* Scroll to bottom indicator */}
          <AnimatePresence>
            {showScrollDown && (
              <motion.button
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 10 }}
                onClick={scrollToBottom}
                className="absolute bottom-28 left-1/2 -translate-x-1/2 h-9 w-9 rounded-full bg-slate-800 text-white flex items-center justify-center shadow-lg hover:bg-slate-900 transition-colors z-10 cursor-pointer"
              >
                <ArrowDown className="h-4 w-4" />
              </motion.button>
            )}
          </AnimatePresence>

          {/* Sticky Input Bar — pinned to bottom */}
          <div className="sticky bottom-0 bg-gradient-to-t from-slate-50 via-slate-50 to-slate-50/0 dark:from-[#0b1220] dark:via-[#0b1220] dark:to-transparent pt-6 pb-4 px-4 md:px-6 z-10">
            <div className="w-full">
              {/* Input Form */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSend(inputValue);
                }}
                className="flex items-end gap-2 bg-white border border-slate-200 rounded-2xl p-2 shadow-sm focus-within:border-blue-500/40 focus-within:shadow-md transition-all duration-200"
              >
                <textarea
                  value={inputValue}
                  onChange={(e) => {
                    setInputValue(e.target.value);
                    // Auto-resize
                    e.target.style.height = 'auto';
                    e.target.style.height = Math.min(e.target.scrollHeight, 120) + 'px';
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleSend(inputValue);
                    }
                  }}
                  placeholder="Describe what you want to schedule..."
                  rows={1}
                  className="flex-1 bg-transparent px-3 py-2.5 text-sm text-slate-900 placeholder-slate-400 focus:outline-none resize-none min-h-[40px] max-h-[120px]"
                  disabled={isSending || !activeConversationId}
                />
                <button
                  type="submit"
                  disabled={isSending || !inputValue.trim() || !activeConversationId}
                  className="h-10 w-10 shrink-0 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-30 disabled:bg-slate-350 text-white flex items-center justify-center transition-all duration-200 shadow-sm shadow-blue-500/20 transform active:scale-95 cursor-pointer"
                >
                  <Send className="h-4 w-4" />
                </button>
              </form>

                              <p className="text-center text-[10px] text-slate-400 mt-2">
                                Schedule Companion can make mistakes. Verify important deadlines.
                              </p>
                            </div>
                          </div>
                        </div>
                      </div>

        {/* RIGHT COLUMN: Live Sidebar Timeline Preview (outstanding visual preview) */}
        <AnimatePresence>
          {showSidebar && (
            <motion.div 
              initial={{ width: 0, opacity: 0 }}
              animate={{ width: 384, opacity: 1 }}
              exit={{ width: 0, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 300, damping: 30 }}
              className="hidden lg:flex w-80 xl:w-96 shrink-0 flex-col bg-white h-[calc(100vh-56px)] md:h-screen sticky top-0 overflow-hidden z-10 border-l border-slate-200"
            >
              {/* Header */}
              <div className="p-5 border-b border-slate-200/80 bg-slate-50/50 flex items-center justify-between">
                <div className="space-y-0.5">
                  <h3 className="font-sans font-bold text-sm text-slate-900">Workspace Timeline</h3>
                  <p className="text-[10px] text-slate-500">Live preview of calendar updates</p>
                </div>
                <button 
                  onClick={fetchTimeline}
                  disabled={loadingTimeline}
                  className="p-2 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100 transition-colors disabled:opacity-50 cursor-pointer"
                  title="Sync preview"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loadingTimeline ? 'animate-spin' : ''}`} />
                </button>
              </div>

              {/* Tab selectors */}
              <div className="flex border-b border-slate-100 p-2 gap-1 bg-slate-50/20">
                <button
                  onClick={() => setPreviewTab('today')}
                  className={`flex-1 text-center py-2 rounded-xl text-[11px] font-bold transition-all cursor-pointer ${
                    previewTab === 'today' 
                      ? 'bg-blue-600 text-white shadow-sm' 
                      : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100'
                  }`}
                >
                  Today
                </button>
                <button
                  onClick={() => setPreviewTab('session')}
                  className={`flex-1 text-center py-2 rounded-xl text-[11px] font-bold transition-all relative cursor-pointer ${
                    previewTab === 'session' 
                      ? 'bg-blue-600 text-white shadow-sm' 
                      : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100'
                  }`}
                >
                  New Scheduled
                  {hasUnseenBlocks && sessionBlocks.length > 0 && (
                    <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-red-500" role="status" aria-label="New schedule" />
                  )}
                </button>
              </div>

              {/* List panel */}
              <div className="flex-1 overflow-y-auto p-5 scrollbar-thin">
                {activeSidebarBlocks.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center space-y-3.5 px-4">
                    <Calendar className="h-10 w-10 text-slate-200 animate-pulse" />
                    <div className="space-y-1">
                      <p className="text-xs font-semibold text-slate-700">
                        {previewTab === 'today' ? 'Timeline is clear' : 'No blocks generated yet'}
                      </p>
                      <p className="text-[10px] text-slate-450 leading-relaxed max-w-[180px] mx-auto">
                        {previewTab === 'today' 
                          ? 'No events scheduled for today. Proposed blocks for other days appear under New Scheduled.' 
                          : 'Type a query like "Plan study session" to generate blocks.'
                        }
                      </p>
                    </div>
                  </div>
                ) : (
                  <motion.div 
                    variants={containerVariants}
                    initial="hidden"
                    animate="show"
                    className="space-y-4"
                  >
                    {activeSidebarBlocks.map((block) => (
                      <motion.div 
                        key={block._id}
                        variants={itemVariants}
                        className={`group relative pl-5 border-l-2 last:pb-0 pb-1 transition-all ${
                          block.status === 'completed' 
                            ? 'border-emerald-200' 
                            : block.isPending
                              ? 'border-amber-300'
                            : 'border-blue-200 hover:border-blue-500'
                        }`}
                      >
                        {/* Ring dot */}
                        <span className={`absolute -left-[6px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-white ring-4 transition-all ${
                          block.status === 'completed' 
                            ? 'bg-emerald-500 ring-emerald-50' 
                            : block.isPending
                              ? 'bg-amber-500 ring-amber-50'
                            : 'bg-blue-600 ring-blue-50 group-hover:scale-110'
                        }`} />

                        {/* Timeline card container */}
                        <div className={`p-3.5 rounded-2xl border transition-all ${
                          block.status === 'completed' 
                            ? 'bg-emerald-50/30 border-emerald-100 opacity-70' 
                            : block.isPending
                              ? 'bg-amber-50/40 border-amber-200/80'
                            : 'bg-slate-50 border-slate-200/80 hover:border-blue-500/25 hover:bg-white hover:shadow-sm'
                        }`}>
                          <div className="flex justify-between items-start gap-2.5">
                            <div>
                              <h4 className={`font-bold text-xs text-slate-900 group-hover:text-blue-700 transition-colors ${
                                block.status === 'completed' ? 'line-through text-slate-400' : ''
                              }`}>
                                {block.title}
                              </h4>
                              <span className="text-[9px] text-slate-500 font-medium block mt-0.5">
                                {block.date}
                              </span>
                            </div>
                            
                            {/* Interactive direct actions — only for persisted blocks */}
                            {!block.isPending && (
                              <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                {block.status !== 'completed' && (
                                  <button
                                    onClick={() => handleCompleteBlock(block._id)}
                                    className="p-1 rounded-lg hover:bg-emerald-100/50 text-slate-450 hover:text-emerald-600 cursor-pointer transition-colors"
                                    title="Mark Completed"
                                  >
                                    <CheckCircle className="h-3.5 w-3.5" />
                                  </button>
                                )}
                                <button
                                  onClick={() => setPendingBlockDelete(block._id)}
                                  className="p-1 rounded-lg hover:bg-red-100/50 text-slate-450 hover:text-red-650 cursor-pointer transition-colors"
                                  title="Delete Time Block"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            )}
                          </div>

                          <div className="flex items-center justify-between mt-2.5 pt-2 border-t border-slate-100">
                            <span className="text-[9px] text-slate-500 flex items-center gap-1 font-medium">
                              <Clock className="h-3 w-3 text-slate-400" /> {formatBlockTime(block) || 'All day'}
                            </span>
                            <span className={`text-[8px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-full ${
                              block.status === 'completed'
                                ? 'bg-emerald-100/60 text-emerald-700'
                                : block.isPending
                                  ? 'bg-amber-100 text-amber-800'
                                : 'bg-blue-50 text-blue-700'
                            }`}>
                              {block.isPending ? 'proposed' : block.status}
                            </span>
                          </div>
                        </div>
                      </motion.div>
                    ))}
                  </motion.div>
                )}
              </div>

              {/* Quick Info bar */}
              <div className="p-4 bg-slate-50 border-t border-slate-150 flex items-center gap-2">
                <Info className="h-3.5 w-3.5 text-blue-600 shrink-0" />
                <p className="text-[9px] text-slate-500 leading-normal">
                  Proposed blocks show here before you confirm. Confirmed blocks sync with your calendar.
                </p>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </DashboardLayout>
  );
}

export default function ChatPage() {
  return (
    <Suspense fallback={
      <div className="flex h-screen w-screen items-center justify-center bg-slate-50">
        <div className="text-center space-y-4">
          <div className="h-16 w-16 rounded-2xl bg-blue-600/10 border border-blue-500/20 flex items-center justify-center mx-auto">
            <Loader2 className="h-8 w-8 animate-spin text-blue-600" />
          </div>
          <p className="text-slate-500 font-sans text-sm">Curating your workspace...</p>
        </div>
      </div>
    }>
      <ChatContent />
    </Suspense>
  );
}
