export interface User {
  id: string;
  name: string;
  email: string;
  role?: 'user' | 'admin';
  onboardingCompleted?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface Task {
  _id: string;
  userId: string;
  title: string;
  description: string;
  deadlineDate: string | null;
  deadlineTime: string | null;
  estimatedMinutes: number | null;
  priority: 'low' | 'medium' | 'high';
  status: 'pending' | 'in_progress' | 'completed';
  source: 'manual' | 'chat';
  createdAt?: string;
  updatedAt?: string;
}

export interface ScheduleBlock {
  _id: string;
  userId: string;
  taskId: string; // references Task
  title: string;
  date: string; // YYYY-MM-DD
  startTime: string | null; // HH:MM
  endTime: string | null; // HH:MM
  durationMinutes: number | null;
  status: 'scheduled' | 'completed' | 'missed';
  /** Client-only: proposed block awaiting Confirm schedule */
  isPending?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface BusyBlock {
  _id?: string;
  type: 'recurring' | 'dated';
  dayOfWeek?: number; // 0-6
  date?: string; // YYYY-MM-DD
  startTime: string; // HH:MM
  endTime: string; // HH:MM
  label: string;
}

export interface UserPreference {
  _id: string;
  userId: string;
  wakeUpTime: string; // HH:MM
  sleepTime: string; // HH:MM
  preferredWorkStart: string; // HH:MM
  preferredWorkEnd: string; // HH:MM
  maxTaskHoursPerDay: number;
  breakDurationMinutes: number;
  timezone: string;
  busyBlocks: BusyBlock[];
  createdAt?: string;
  updatedAt?: string;
}

export interface Conversation {
  _id: string;
  title: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface SuggestedSlot {
  title: string;
  date: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
}

export interface PendingSchedule {
  kind: 'blocks' | 'slot';
  status: 'pending' | 'confirmed' | 'rejected';
  taskId?: string | null;
  title?: string;
  estimatedMinutes?: number | null;
  deadlineDate?: string | null;
  blocks?: Array<{
    title: string;
    date: string;
    startTime: string | null;
    endTime: string | null;
    durationMinutes: number | null;
  }>;
  slots?: SuggestedSlot[];
  replaceExisting?: boolean;
  selectedSlotIndex?: number;
}

export interface ChatMessage {
  _id?: string;
  role: 'user' | 'assistant';
  content: string;
  conversationId?: string;
  parsedIntent?: {
    intent?: string;
    action?: string;
    confidence?: number;
    title?: string;
    estimatedMinutes?: number;
    deadlineDate?: string;
    deadlineTime?: string;
    actionTaken?: string;
    taskTitle?: string;
    logId?: string | null;
    duration?: number;
    deadline?: string;
  } | null;
  actionTaken?: string | null;
  needsConfirmation?: boolean;
  pendingScheduleConfirmation?: boolean;
  pendingSchedule?: PendingSchedule | null;
  quickActions?: Array<{
    id: string;
    label: string;
    message: string;
  }>;
  suggestedSlots?: SuggestedSlot[];
  createdAt?: string;
  task?: Task | null;
  tasks?: Task[] | null;
  scheduleBlocks?: ScheduleBlock[] | null;
  warning?: string | null;
}
