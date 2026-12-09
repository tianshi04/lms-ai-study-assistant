import {
  useQuery,
  useMutation,
  useQueryClient,
  type UseQueryOptions,
  type UseMutationOptions,
} from "@tanstack/react-query";
import { getRpcClient } from "@/lib/connect_client";
import { useAuth } from "@/components/providers/AuthProvider";
import {
  NotificationService,
  type NotificationItem,
  type NotificationCategory,
  type NotificationPreferences,
  type SystemAnnouncement,
  type EmailDeliveryStatus,
  type GetAdminEmailOverviewResponse,
  type ListAdminEmailOutboxResponse,
  type RetryAdminEmailResponse,
  type SendAdminTestEmailResponse,
  type ComposeAdminEmailResponse,
} from "@/gen/notification/v1/notification_pb";

/**
 * Fetch notifications list for current user.
 */
export function useNotificationsQuery(
  categoryFilter?: NotificationCategory,
  unreadOnly?: boolean,
  pageSize?: number,
  pageToken?: string,
  options?: Partial<
    UseQueryOptions<
      { notifications: NotificationItem[]; unreadCount: number; nextPageToken: string },
      Error
    >
  >,
) {
  const { userId, isAuthenticated } = useAuth();
  return useQuery<
    { notifications: NotificationItem[]; unreadCount: number; nextPageToken: string },
    Error
  >({
    queryKey: ["notifications", userId, categoryFilter, unreadOnly, pageSize, pageToken],
    queryFn: async () => {
      const client = getRpcClient(NotificationService);
      const res = await client.listNotifications({
        categoryFilter: categoryFilter ?? 0,
        unreadOnly: unreadOnly ?? false,
        pageSize: pageSize ?? 20,
        pageToken: pageToken ?? "",
      });
      return {
        notifications: res.notifications || [],
        unreadCount: res.unreadCount || 0,
        nextPageToken: res.nextPageToken || "",
      };
    },
    enabled: isAuthenticated,
    refetchInterval: 30000,
    ...options,
  });
}

/**
 * Fetch unread notifications count for badge counter.
 */
export function useUnreadCountQuery(options?: Partial<UseQueryOptions<number, Error>>) {
  const { userId, isAuthenticated } = useAuth();
  return useQuery<number, Error>({
    queryKey: ["unreadNotificationCount", userId],
    queryFn: async () => {
      const client = getRpcClient(NotificationService);
      const res = await client.getUnreadCount({});
      return res.unreadCount || 0;
    },
    enabled: isAuthenticated,
    refetchInterval: 15000,
    ...options,
  });
}

/**
 * Mutation to mark specific notification IDs as read.
 */
export function useMarkAsReadMutation(
  options?: Partial<
    UseMutationOptions<{ success: boolean; updatedCount: number }, Error, string[]>
  >,
) {
  const queryClient = useQueryClient();
  return useMutation<{ success: boolean; updatedCount: number }, Error, string[]>({
    mutationFn: async (notificationIds: string[]) => {
      const client = getRpcClient(NotificationService);
      const res = await client.markAsRead({ notificationIds });
      return { success: res.success, updatedCount: res.updatedCount };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
      queryClient.invalidateQueries({ queryKey: ["unreadNotificationCount"] });
    },
    ...options,
  });
}

/**
 * Mutation to mark all notifications as read.
 */
export function useMarkAllAsReadMutation(
  options?: Partial<
    UseMutationOptions<
      { success: boolean; updatedCount: number },
      Error,
      NotificationCategory | undefined
    >
  >,
) {
  const queryClient = useQueryClient();
  return useMutation<
    { success: boolean; updatedCount: number },
    Error,
    NotificationCategory | undefined
  >({
    mutationFn: async (categoryFilter?: NotificationCategory) => {
      const client = getRpcClient(NotificationService);
      const res = await client.markAllAsRead({ categoryFilter: categoryFilter ?? 0 });
      return { success: res.success, updatedCount: res.updatedCount };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
      queryClient.invalidateQueries({ queryKey: ["unreadNotificationCount"] });
    },
    ...options,
  });
}

/**
 * Fetch notification preferences for current user.
 */
export function useNotificationPreferencesQuery(
  options?: Partial<UseQueryOptions<NotificationPreferences | null, Error>>,
) {
  const { userId, isAuthenticated } = useAuth();
  return useQuery<NotificationPreferences | null, Error>({
    queryKey: ["notificationPreferences", userId],
    queryFn: async () => {
      const client = getRpcClient(NotificationService);
      const res = await client.getNotificationPreferences({});
      return res.preferences ?? null;
    },
    enabled: isAuthenticated,
    ...options,
  });
}

/**
 * Mutation to update notification preferences.
 */
export function useUpdateNotificationPreferencesMutation(
  options?: Partial<
    UseMutationOptions<NotificationPreferences | null, Error, NotificationPreferences>
  >,
) {
  const queryClient = useQueryClient();
  return useMutation<NotificationPreferences | null, Error, NotificationPreferences>({
    mutationFn: async (preferences: NotificationPreferences) => {
      const client = getRpcClient(NotificationService);
      const res = await client.updateNotificationPreferences({ preferences });
      return res.preferences ?? null;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["notificationPreferences"] });
    },
    ...options,
  });
}

/**
 * Admin query: paginated history of system announcements.
 */
export function useSystemAnnouncementsQuery(
  page = 1,
  pageSize = 20,
  options?: Partial<UseQueryOptions<{ announcements: SystemAnnouncement[]; total: number }, Error>>,
) {
  const { isSuperAdmin } = useAuth();
  return useQuery<{ announcements: SystemAnnouncement[]; total: number }, Error>({
    queryKey: ["systemAnnouncements", page, pageSize],
    queryFn: async () => {
      const client = getRpcClient(NotificationService);
      const res = await client.listSystemAnnouncements({ page, pageSize });
      return {
        announcements: res.announcements || [],
        total: res.total || 0,
      };
    },
    enabled: isSuperAdmin,
    refetchInterval: 15000,
    ...options,
  });
}

export interface CreateSystemAnnouncementInput {
  title: string;
  content: string;
  actionUrl: string;
  startsAt: string;
}

/**
 * Admin mutation: create a new system announcement.
 */
export function useCreateSystemAnnouncementMutation(
  options?: Partial<
    UseMutationOptions<SystemAnnouncement | null, Error, CreateSystemAnnouncementInput>
  >,
) {
  const queryClient = useQueryClient();
  return useMutation<SystemAnnouncement | null, Error, CreateSystemAnnouncementInput>({
    mutationFn: async (input) => {
      const client = getRpcClient(NotificationService);
      const res = await client.createSystemAnnouncement(input);
      return res.announcement ?? null;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["systemAnnouncements"] });
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
      queryClient.invalidateQueries({ queryKey: ["unreadNotificationCount"] });
    },
    ...options,
  });
}

/**
 * Admin mutation: cancel a scheduled system announcement.
 */
export function useCancelSystemAnnouncementMutation(
  options?: Partial<UseMutationOptions<SystemAnnouncement | null, Error, string>>,
) {
  const queryClient = useQueryClient();
  return useMutation<SystemAnnouncement | null, Error, string>({
    mutationFn: async (id: string) => {
      const client = getRpcClient(NotificationService);
      const res = await client.cancelSystemAnnouncement({ id });
      return res.announcement ?? null;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["systemAnnouncements"] });
    },
    ...options,
  });
}

export function useAdminEmailOverviewQuery(
  options?: Partial<UseQueryOptions<GetAdminEmailOverviewResponse>>,
) {
  const { userId, isAuthenticated } = useAuth();
  return useQuery<GetAdminEmailOverviewResponse>({
    queryKey: ["adminEmailOverview", userId],
    queryFn: async () => {
      const client = getRpcClient(NotificationService);
      return client.getAdminEmailOverview({});
    },
    enabled: isAuthenticated && !!userId,
    refetchInterval: 15000,
    ...options,
  });
}

export function useAdminEmailOutboxQuery(
  params: {
    statusFilter: EmailDeliveryStatus;
    searchQuery: string;
    page: number;
    pageSize: number;
  },
  options?: Partial<UseQueryOptions<ListAdminEmailOutboxResponse>>,
) {
  const { userId, isAuthenticated } = useAuth();
  return useQuery<ListAdminEmailOutboxResponse>({
    queryKey: [
      "adminEmailOutbox",
      userId,
      params.statusFilter,
      params.searchQuery,
      params.page,
      params.pageSize,
    ],
    queryFn: async () => {
      const client = getRpcClient(NotificationService);
      return client.listAdminEmailOutbox({
        statusFilter: params.statusFilter,
        searchQuery: params.searchQuery,
        page: params.page,
        pageSize: params.pageSize,
      });
    },
    enabled: isAuthenticated && !!userId,
    refetchInterval: 15000,
    ...options,
  });
}

export function useRetryAdminEmailMutation(
  options?: Partial<UseMutationOptions<RetryAdminEmailResponse, Error, { emailId: string }>>,
) {
  const queryClient = useQueryClient();
  return useMutation<RetryAdminEmailResponse, Error, { emailId: string }>({
    mutationFn: async ({ emailId }) => {
      const client = getRpcClient(NotificationService);
      return client.retryAdminEmail({ emailId });
    },
    ...options,
    onSuccess: (data, variables, onMutateResult, context) => {
      queryClient.invalidateQueries({ queryKey: ["adminEmailOverview"] });
      queryClient.invalidateQueries({ queryKey: ["adminEmailOutbox"] });
      options?.onSuccess?.(data, variables, onMutateResult, context);
    },
  });
}

export function useSendAdminTestEmailMutation(
  options?: Partial<
    UseMutationOptions<SendAdminTestEmailResponse, Error, { recipientEmail: string }>
  >,
) {
  const queryClient = useQueryClient();
  return useMutation<SendAdminTestEmailResponse, Error, { recipientEmail: string }>({
    mutationFn: async ({ recipientEmail }) => {
      const client = getRpcClient(NotificationService);
      return client.sendAdminTestEmail({ recipientEmail });
    },
    ...options,
    onSuccess: (data, variables, onMutateResult, context) => {
      queryClient.invalidateQueries({ queryKey: ["adminEmailOverview"] });
      queryClient.invalidateQueries({ queryKey: ["adminEmailOutbox"] });
      options?.onSuccess?.(data, variables, onMutateResult, context);
    },
  });
}

export function useComposeAdminEmailMutation(
  options?: Partial<
    UseMutationOptions<
      ComposeAdminEmailResponse,
      Error,
      {
        recipientEmails: string[];
        targetAudience: string;
        subject: string;
        content: string;
        actionLabel?: string;
        actionUrl?: string;
      }
    >
  >,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input) => {
      const client = getRpcClient(NotificationService);
      return client.composeAdminEmail({
        recipientEmails: input.recipientEmails,
        targetAudience: input.targetAudience,
        subject: input.subject,
        content: input.content,
        actionLabel: input.actionLabel ?? "",
        actionUrl: input.actionUrl ?? "",
      });
    },
    ...options,
    onSuccess: (data, variables, onMutateResult, context) => {
      queryClient.invalidateQueries({ queryKey: ["adminEmailOverview"] });
      queryClient.invalidateQueries({ queryKey: ["adminEmailOutbox"] });
      options?.onSuccess?.(data, variables, onMutateResult, context);
    },
  });
}
