import type { Course, LearningItem } from "@/gen/catalog/v1/catalog_pb";
import type { LearningProgress, PersonalNote } from "@/gen/learning/v1/learning_pb";
import type { ResponsivePanelState } from "@/lib/player_initial_state";

export type SidebarTab = "transcript" | "notes" | "forum" | "deadlines" | "ai_assistant";

export interface LearnSidebarWorkspaceProps {
  courseId: string;
  course: Course | null;
  activeItem: LearningItem | null;
  progress: LearningProgress | null;
  notes: PersonalNote[];
  allCourseNotes?: PersonalNote[];
  isItemLockedById?: (itemId: string) => boolean;
  highlightText: string;
  noteComment: string;
  savingNote: boolean;
  noteError?: string;
  activeTab: SidebarTab;
  isPanelOpen: ResponsivePanelState;
  isVideoItem: boolean;
  isLectureItem: boolean;
  isPreviewMode: boolean;
  isAiSupported: boolean;
  externalAiPrompt: string | null;
  urlThreadId: string | null;
  nextItem: LearningItem | null;
  onTabClick: (tab: SidebarTab) => void;
  onCloseAiAssistant: () => void;
  onClosePanel: () => void;
  onSeekVideo: (seconds: number) => void;
  onNextLesson: () => void;
  onNoteCreated: (note: PersonalNote) => void;
  onHighlightTextChange: (text: string) => void;
  onNoteCommentChange: (text: string) => void;
  onSaveNote: (e: React.FormEvent) => void | Promise<void>;
  onDeleteNote: (noteId: string) => void;
  onResetDeadlines: () => void;
  onExternalPromptConsumed: () => void;
  isExpanded: boolean;
  onToggleExpand: () => void;
}
