import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { getRpcClient } from "@/lib/connect_client";
import { useAuth } from "@/components/providers/AuthProvider";
import {
  AiChatService,
  type ChatAttachmentMeta,
  type ChatMessageItem,
  type ChatThreadItem,
} from "@/gen/ai_chat/v1/ai_chat_pb";

export const AI_CHAT_THREADS_PAGE_SIZE = 20;

export interface ChatThreadsPage {
  threads: ChatThreadItem[];
  nextPageToken: string;
}

export function useInfiniteChatThreadsQuery({
  agentId,
  contextKey = "",
  enabled = true,
}: {
  agentId: string;
  contextKey?: string;
  enabled?: boolean;
}) {
  const { userId, isAuthenticated } = useAuth();
  return useInfiniteQuery<ChatThreadsPage, Error>({
    queryKey: ["aiChatThreads", userId, agentId, contextKey],
    initialPageParam: "",
    queryFn: async ({ pageParam }) => {
      const client = getRpcClient(AiChatService);
      const res = await client.listChatThreads({
        agentId,
        contextKey,
        pageSize: AI_CHAT_THREADS_PAGE_SIZE,
        pageToken: typeof pageParam === "string" ? pageParam : "",
      });
      return {
        threads: res.threads ?? [],
        nextPageToken: res.nextPageToken ?? "",
      };
    },
    getNextPageParam: (lastPage) => lastPage.nextPageToken || undefined,
    enabled: Boolean(isAuthenticated && agentId && enabled),
    staleTime: 0,
  });
}

export async function fetchChatThreadMessages(threadId: string): Promise<{
  thread: ChatThreadItem | undefined;
  messages: ChatMessageItem[];
}> {
  const client = getRpcClient(AiChatService);
  const res = await client.getChatThreadMessages({ threadId });
  return {
    thread: res.thread,
    messages: res.messages ?? [],
  };
}

export interface SaveChatTurnInput {
  threadId?: string;
  agentId: string;
  contextKey?: string;
  userMessage: string;
  assistantMessage: string;
  userAttachments?: Array<Pick<ChatAttachmentMeta, "filename" | "mediaType" | "kind">>;
}

export function useSaveChatTurnMutation() {
  const queryClient = useQueryClient();
  const { userId } = useAuth();

  return useMutation({
    mutationFn: async (input: SaveChatTurnInput) => {
      const client = getRpcClient(AiChatService);
      return await client.saveChatTurn({
        threadId: input.threadId ?? "",
        agentId: input.agentId,
        contextKey: input.contextKey ?? "",
        userMessage: input.userMessage,
        assistantMessage: input.assistantMessage,
        userAttachments: input.userAttachments ?? [],
      });
    },
    onSuccess: (_data, variables) => {
      void queryClient.invalidateQueries({
        queryKey: ["aiChatThreads", userId, variables.agentId],
      });
    },
  });
}

export function useDeleteChatThreadMutation() {
  const queryClient = useQueryClient();
  const { userId } = useAuth();

  return useMutation({
    mutationFn: async (threadId: string) => {
      const client = getRpcClient(AiChatService);
      return await client.deleteChatThread({ threadId });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["aiChatThreads", userId],
      });
    },
  });
}

export function useUpdateChatThreadSuggestionsMutation() {
  return useMutation({
    mutationFn: async ({
      threadId,
      suggestions,
    }: {
      threadId: string;
      suggestions: Array<{ title: string; message: string }>;
    }) => {
      const client = getRpcClient(AiChatService);
      return await client.updateChatThreadSuggestions({
        threadId,
        suggestions,
      });
    },
  });
}
