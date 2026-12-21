import {
  keepPreviousData,
  useQuery,
  useMutation,
  useQueryClient,
  type UseQueryOptions,
  type UseMutationOptions,
} from "@tanstack/react-query";
import { getRpcClient } from "@/lib/connect_client";
import { broadcastCatalogInvalidation } from "@/lib/catalog_cache_sync";
import { useAuth } from "@/components/providers/AuthProvider";
import {
  IdentityService,
  InvitationType,
  InvitationStatus,
  type InvitationAction,
  type User,
  type EnterpriseSeat,
  type InstructorApplication,
  type OrganizationMemberDetail,
  type UserOrganizationDetail,
  type Invitation,
  type GetAdminIdentityStatsResponse,
  type GetOrganizationIdentityStatsResponse,
  type ListOrganizationSeatHoldersResponse,
} from "@/gen/identity/v1/identity_pb";

/**
 * Super Admin KPI aggregates owned by the Identity bounded context
 * (users by role, pending instructor applications).
 */
export function useAdminIdentityStatsQuery(
  options?: Partial<UseQueryOptions<GetAdminIdentityStatsResponse, Error>>,
) {
  const { isAuthenticated, isSuperAdmin } = useAuth();
  return useQuery<GetAdminIdentityStatsResponse, Error>({
    queryKey: ["adminIdentityStats"],
    queryFn: async () => {
      const client = getRpcClient(IdentityService);
      return client.getAdminIdentityStats({});
    },
    staleTime: 60 * 1000,
    ...options,
    enabled: isAuthenticated && isSuperAdmin && (options?.enabled ?? true),
  });
}

/**
 * Custom TanStack Query hook for fetching current user profile.
 */
export function useUserProfileQuery(
  userId?: string,
  options?: Partial<UseQueryOptions<User, Error>>,
) {
  const { isAuthenticated } = useAuth();
  return useQuery<User, Error>({
    queryKey: ["userProfile", userId],
    queryFn: async () => {
      if (!userId) throw new Error("No user ID provided");
      const client = getRpcClient(IdentityService);
      const res = await client.getUserProfile({ userId });
      if (!res.user) throw new Error("User profile not found");
      return res.user;
    },
    ...options,
    enabled: isAuthenticated && !!userId && (options?.enabled ?? true),
  });
}

export function useOrganizationIdentityStatsQuery(
  organizationId: string,
  options?: Partial<UseQueryOptions<GetOrganizationIdentityStatsResponse, Error>>,
) {
  const { isAuthenticated } = useAuth();
  return useQuery<GetOrganizationIdentityStatsResponse, Error>({
    queryKey: ["organizationIdentityStats", organizationId],
    queryFn: async () => {
      const client = getRpcClient(IdentityService);
      return client.getOrganizationIdentityStats({ organizationId });
    },
    staleTime: 60 * 1000,
    ...options,
    enabled: isAuthenticated && !!organizationId && (options?.enabled ?? true),
  });
}

export interface OrganizationSeatHoldersParams {
  organizationId: string;
  page: number;
  pageSize: number;
  searchQuery: string;
  revocableOnly?: boolean;
}

export function useOrganizationSeatHoldersQuery({
  organizationId,
  page,
  pageSize,
  searchQuery,
  revocableOnly = false,
}: OrganizationSeatHoldersParams) {
  const { isAuthenticated } = useAuth();
  return useQuery<ListOrganizationSeatHoldersResponse, Error>({
    queryKey: [
      "organizationSeatHolders",
      organizationId,
      page,
      pageSize,
      searchQuery,
      revocableOnly,
    ],
    queryFn: async () => {
      const client = getRpcClient(IdentityService);
      return client.listOrganizationSeatHolders({
        organizationId,
        page,
        pageSize,
        searchQuery,
        revocableOnly,
      });
    },
    placeholderData: keepPreviousData,
    staleTime: 60 * 1000,
    enabled: isAuthenticated && !!organizationId,
  });
}

/**
 * Custom TanStack Mutation hook for assigning enterprise seat key.
 */
export function useSaveEnterpriseKeyMutation(
  options?: Partial<
    UseMutationOptions<
      { success: boolean; message: string },
      Error,
      { userId: string; enterpriseSeatKey: string }
    >
  >,
) {
  const queryClient = useQueryClient();
  return useMutation<
    { success: boolean; message: string },
    Error,
    { userId: string; enterpriseSeatKey: string }
  >({
    mutationFn: async ({ userId, enterpriseSeatKey }) => {
      const client = getRpcClient(IdentityService);
      const res = await client.assignEnterpriseSeat({ userId, enterpriseSeatKey });
      return { success: res.success, message: res.message };
    },
    ...options,
    onSuccess: (data, variables, context) => {
      queryClient.invalidateQueries({ queryKey: ["enterpriseSeats"] });
      queryClient.invalidateQueries({ queryKey: ["organizationSeatHolders"] });
      queryClient.invalidateQueries({ queryKey: ["organizationIdentityStats"] });
      queryClient.invalidateQueries({ queryKey: ["userProfile", variables.userId] });
      options?.onSuccess?.(data, variables, context as unknown as never, queryClient as never);
    },
  });
}

export interface EnterpriseSeatsFilter {
  partnerName?: string;
  organizationId?: string;
}

export function useEnterpriseSeatsQuery(
  filters?: EnterpriseSeatsFilter,
  options?: Partial<UseQueryOptions<EnterpriseSeat[], Error>>,
) {
  const { isAuthenticated } = useAuth();
  const partnerName = filters?.partnerName ?? "";
  const organizationId = filters?.organizationId ?? "";
  return useQuery<EnterpriseSeat[], Error>({
    queryKey: ["enterpriseSeats", partnerName, organizationId],
    queryFn: async () => {
      const client = getRpcClient(IdentityService);
      const res = await client.listEnterpriseSeats({ partnerName, organizationId });
      return res.seats;
    },
    ...options,
    enabled: isAuthenticated && (options?.enabled ?? true),
  });
}

/**
 * Custom TanStack Mutation hook for revoking enterprise seat.
 */
export function useRevokeEnterpriseSeatMutation(
  options?: Partial<
    UseMutationOptions<{ success: boolean; message: string }, Error, { userId: string }>
  >,
) {
  const queryClient = useQueryClient();
  return useMutation<{ success: boolean; message: string }, Error, { userId: string }>({
    mutationFn: async ({ userId }) => {
      const client = getRpcClient(IdentityService);
      const res = await client.revokeEnterpriseSeat({ userId });
      return { success: res.success, message: res.message };
    },
    ...options,
    onSuccess: (data, variables, context) => {
      queryClient.invalidateQueries({ queryKey: ["enterpriseSeats"] });
      queryClient.invalidateQueries({ queryKey: ["organizationSeatHolders"] });
      queryClient.invalidateQueries({ queryKey: ["organizationIdentityStats"] });
      queryClient.invalidateQueries({ queryKey: ["userProfile", variables.userId] });
      options?.onSuccess?.(data, variables, context as unknown as never, queryClient as never);
    },
  });
}

export function useUpdateInstructorProfileMutation(
  options?: Partial<
    UseMutationOptions<User | undefined, Error, { title: string; signatureImageUrl: string }>
  >,
) {
  return useMutation<User | undefined, Error, { title: string; signatureImageUrl: string }>({
    mutationFn: async ({ title, signatureImageUrl }) => {
      const client = getRpcClient(IdentityService);
      const res = await client.updateInstructorProfile({ title, signatureImageUrl });
      return res.user;
    },
    ...options,
  });
}

export function useSubmitInstructorApplicationMutation(
  options?: Partial<
    UseMutationOptions<
      void,
      Error,
      {
        title: string;
        bio: string;
        linkedinUrl?: string;
        cvUrl?: string;
        demoVideoUrl?: string;
      }
    >
  >,
) {
  const queryClient = useQueryClient();
  return useMutation<
    void,
    Error,
    {
      title: string;
      bio: string;
      linkedinUrl?: string;
      cvUrl?: string;
      demoVideoUrl?: string;
    }
  >({
    mutationFn: async ({ title, bio, linkedinUrl, cvUrl, demoVideoUrl }) => {
      const client = getRpcClient(IdentityService);
      await client.submitInstructorApplication({
        title,
        bio,
        linkedinUrl: linkedinUrl || "",
        cvUrl: cvUrl || "",
        demoVideoUrl: demoVideoUrl || "",
      });
    },
    ...options,
    onSuccess: (data, variables, context) => {
      queryClient.invalidateQueries({ queryKey: ["myInstructorApplication"] });
      options?.onSuccess?.(data, variables, context as unknown as never, queryClient as never);
    },
  });
}

export function useMyInstructorApplicationQuery(
  options?: Partial<UseQueryOptions<InstructorApplication | null, Error>>,
) {
  const { isAuthenticated } = useAuth();
  return useQuery<InstructorApplication | null, Error>({
    queryKey: ["myInstructorApplication"],
    queryFn: async () => {
      const client = getRpcClient(IdentityService);
      const res = await client.getMyInstructorApplication({});
      return res.application ?? null;
    },
    ...options,
    enabled: isAuthenticated && (options?.enabled ?? true),
  });
}

export function useListInstructorApplicationsQuery(
  statusFilter: string = "",
  options?: Partial<UseQueryOptions<InstructorApplication[], Error>>,
) {
  const { isAuthenticated } = useAuth();
  return useQuery<InstructorApplication[], Error>({
    queryKey: ["instructorApplications", statusFilter],
    queryFn: async () => {
      const client = getRpcClient(IdentityService);
      const res = await client.listInstructorApplications({ statusFilter });
      return res.applications || [];
    },
    ...options,
    enabled: isAuthenticated && (options?.enabled ?? true),
  });
}

export function useReviewInstructorApplicationMutation(
  options?: Partial<
    UseMutationOptions<
      InstructorApplication | undefined,
      Error,
      { applicationId: string; approve: boolean; rejectionReason?: string }
    >
  >,
) {
  const queryClient = useQueryClient();
  return useMutation<
    InstructorApplication | undefined,
    Error,
    { applicationId: string; approve: boolean; rejectionReason?: string }
  >({
    mutationFn: async ({ applicationId, approve, rejectionReason }) => {
      const client = getRpcClient(IdentityService);
      const res = await client.reviewInstructorApplication({
        applicationId,
        approve,
        rejectionReason: rejectionReason || "",
      });
      return res.application;
    },
    ...options,
    onSuccess: (data, variables, context) => {
      queryClient.invalidateQueries({ queryKey: ["instructorApplications"] });
      queryClient.invalidateQueries({ queryKey: ["myInstructorApplication"] });
      queryClient.invalidateQueries({ queryKey: ["adminIdentityStats"] });
      options?.onSuccess?.(data, variables, context as unknown as never, queryClient as never);
    },
  });
}

export function useOrganizationMembersQuery(
  organizationId: string = "org_default",
  options?: Partial<UseQueryOptions<OrganizationMemberDetail[], Error>>,
) {
  return useQuery<OrganizationMemberDetail[], Error>({
    queryKey: ["organizationMembers", organizationId],
    queryFn: async () => {
      const client = getRpcClient(IdentityService);
      const res = await client.listOrganizationMembers({ organizationId });
      return res.members || [];
    },
    enabled: !!organizationId,
    ...options,
  });
}

export function useAddOrganizationMemberMutation(
  options?: Partial<
    UseMutationOptions<
      OrganizationMemberDetail,
      Error,
      { email: string; roleId: string; organizationId?: string }
    >
  >,
) {
  const queryClient = useQueryClient();
  const { onSuccess, ...restOptions } = options || {};
  return useMutation<
    OrganizationMemberDetail,
    Error,
    { email: string; roleId: string; organizationId?: string }
  >({
    ...restOptions,
    mutationFn: async ({ email, roleId, organizationId = "" }) => {
      const client = getRpcClient(IdentityService);
      const res = await client.addOrganizationMember({
        email,
        roleId,
        organizationId,
      });
      if (!res.member) {
        throw new Error("Không thể thêm hoặc cập nhật thành viên");
      }
      return res.member;
    },
    onSuccess: async (data, variables, context, mutationContext) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["organizationMembers"] }),
        queryClient.invalidateQueries({ queryKey: ["organizationAuditLogs"] }),
        queryClient.invalidateQueries({ queryKey: ["organizationIdentityStats"] }),
        queryClient.invalidateQueries({ queryKey: ["myOrganizations"], refetchType: "all" }),
      ]);
      await onSuccess?.(data, variables, context, mutationContext);
    },
  });
}

export function useRemoveOrganizationMemberMutation(
  options?: Partial<
    UseMutationOptions<boolean, Error, { userId: string; organizationId?: string }>
  >,
) {
  const queryClient = useQueryClient();
  const { onSuccess, ...restOptions } = options || {};
  return useMutation<boolean, Error, { userId: string; organizationId?: string }>({
    ...restOptions,
    mutationFn: async ({ userId, organizationId = "" }) => {
      const client = getRpcClient(IdentityService);
      const res = await client.removeOrganizationMember({
        userId,
        organizationId,
      });
      return res.success;
    },
    onSuccess: async (data, variables, context, mutationContext) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["organizationMembers"] }),
        queryClient.invalidateQueries({ queryKey: ["organizationAuditLogs"] }),
        queryClient.invalidateQueries({ queryKey: ["organizationIdentityStats"] }),
        queryClient.invalidateQueries({ queryKey: ["myOrganizations"], refetchType: "all" }),
      ]);
      await onSuccess?.(data, variables, context, mutationContext);
    },
  });
}

export function useListOrganizationAuditLogsQuery(
  organizationId: string,
  options?: { enabled?: boolean },
) {
  const { isAuthenticated } = useAuth();
  return useQuery({
    queryKey: ["organizationAuditLogs", organizationId],
    queryFn: async () => {
      if (!organizationId) return [];
      const client = getRpcClient(IdentityService);
      const res = await client.listOrganizationAuditLogs({ organizationId });
      return res.logs;
    },
    enabled: isAuthenticated && Boolean(organizationId) && (options?.enabled ?? true),
  });
}

export function useMyInvitationsQuery(
  statusFilter?: InvitationStatus,
  options?: Partial<UseQueryOptions<Invitation[], Error>>,
) {
  const { isAuthenticated } = useAuth();
  return useQuery<Invitation[], Error>({
    queryKey: ["myInvitations", statusFilter],
    queryFn: async () => {
      const client = getRpcClient(IdentityService);
      const res = await client.listMyInvitations({
        statusFilter: statusFilter ?? InvitationStatus.UNSPECIFIED,
      });
      return res.invitations || [];
    },
    enabled: isAuthenticated && (options?.enabled ?? true),
    ...options,
  });
}

export function useSentInvitationsQuery(
  type?: InvitationType,
  targetId?: string,
  options?: Partial<UseQueryOptions<Invitation[], Error>>,
) {
  const { isAuthenticated } = useAuth();
  return useQuery<Invitation[], Error>({
    queryKey: ["sentInvitations", type, targetId],
    queryFn: async () => {
      const client = getRpcClient(IdentityService);
      const res = await client.listSentInvitations({
        type: type ?? InvitationType.UNSPECIFIED,
        targetId: targetId ?? "",
      });
      return res.invitations || [];
    },
    enabled: isAuthenticated && (options?.enabled ?? true),
    ...options,
  });
}

export function useGetInvitationByTokenQuery(
  token: string,
  options?: Partial<UseQueryOptions<Invitation | null, Error>>,
) {
  return useQuery<Invitation | null, Error>({
    queryKey: ["invitationByToken", token],
    queryFn: async () => {
      if (!token) return null;
      const client = getRpcClient(IdentityService);
      const res = await client.getInvitationByToken({ token });
      return res.invitation ?? null;
    },
    enabled: !!token && (options?.enabled ?? true),
    ...options,
  });
}

const INVITATION_RESPONSE_INVALIDATION_KEYS = [
  "myOrganizations",
  "myInvitations",
  "invitationByToken",
  "organizationMembers",
  "organizationIdentityStats",
  "instructorCourses",
  "myEnrolledCourses",
  "courses",
  "paymentAccess",
  "userProfile",
  "enterpriseSeats",
];

export function useCreateInvitationMutation(
  options?: UseMutationOptions<
    Invitation,
    Error,
    {
      type: InvitationType;
      inviteeEmail: string;
      targetId: string;
      targetName?: string;
      roleId?: string;
      message?: string;
    }
  >,
) {
  const queryClient = useQueryClient();
  const { onSuccess, ...restOptions } = options || {};
  return useMutation({
    ...restOptions,
    mutationFn: async (vars) => {
      const client = getRpcClient(IdentityService);
      const res = await client.createInvitation({
        type: vars.type,
        inviteeEmail: vars.inviteeEmail,
        targetId: vars.targetId,
        targetName: vars.targetName ?? "",
        roleId: vars.roleId ?? "",
        message: vars.message ?? "",
      });
      if (!res.invitation) throw new Error("Không thể khởi tạo lời mời.");
      return res.invitation;
    },
    onSuccess: async (data, variables, context, mutationContext) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["sentInvitations"] }),
        queryClient.invalidateQueries({ queryKey: ["myInvitations"] }),
        queryClient.invalidateQueries({ queryKey: ["organizationIdentityStats"] }),
      ]);
      await onSuccess?.(data, variables, context, mutationContext);
    },
  });
}

export function useRespondToInvitationMutation(
  options?: UseMutationOptions<
    { invitation: Invitation | null; success: boolean; message: string },
    Error,
    { invitationId: string; action: InvitationAction; token?: string }
  >,
) {
  const queryClient = useQueryClient();
  const { onSuccess, ...restOptions } = options || {};
  return useMutation({
    ...restOptions,
    mutationFn: async (vars) => {
      const client = getRpcClient(IdentityService);
      const res = await client.respondToInvitation({
        invitationId: vars.invitationId,
        action: vars.action,
        token: vars.token ?? "",
      });
      return {
        invitation: res.invitation ?? null,
        success: res.success,
        message: res.message,
      };
    },
    onSuccess: async (data, variables, context, mutationContext) => {
      if (data.success) {
        await Promise.all([
          queryClient.invalidateQueries({
            queryKey: ["myOrganizations"],
            refetchType: "all",
          }),
          queryClient.invalidateQueries({
            queryKey: ["myInvitations"],
            refetchType: "all",
          }),
          queryClient.invalidateQueries({ queryKey: ["invitationByToken"] }),
          queryClient.invalidateQueries({ queryKey: ["organizationMembers"] }),
          queryClient.invalidateQueries({ queryKey: ["organizationIdentityStats"] }),
          queryClient.invalidateQueries({ queryKey: ["instructorCourses"] }),
          queryClient.invalidateQueries({ queryKey: ["myEnrolledCourses"] }),
          queryClient.invalidateQueries({ queryKey: ["courses"] }),
          queryClient.invalidateQueries({ queryKey: ["paymentAccess"] }),
          queryClient.invalidateQueries({ queryKey: ["userProfile"] }),
          queryClient.invalidateQueries({ queryKey: ["enterpriseSeats"] }),
        ]);
        broadcastCatalogInvalidation(INVITATION_RESPONSE_INVALIDATION_KEYS);
      }
      await onSuccess?.(data, variables, context, mutationContext);
    },
  });
}

export function useCancelInvitationMutation(
  options?: UseMutationOptions<boolean, Error, { invitationId: string }>,
) {
  const queryClient = useQueryClient();
  const { onSuccess, ...restOptions } = options || {};
  return useMutation({
    ...restOptions,
    mutationFn: async ({ invitationId }) => {
      const client = getRpcClient(IdentityService);
      const res = await client.cancelInvitation({ invitationId });
      return res.success;
    },
    onSuccess: async (data, variables, context, mutationContext) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["sentInvitations"] }),
        queryClient.invalidateQueries({ queryKey: ["myInvitations"] }),
        queryClient.invalidateQueries({ queryKey: ["organizationIdentityStats"] }),
      ]);
      await onSuccess?.(data, variables, context, mutationContext);
    },
  });
}

export function useResendInvitationMutation(
  options?: UseMutationOptions<
    { success: boolean; message: string },
    Error,
    { invitationId: string }
  >,
) {
  const queryClient = useQueryClient();
  const { onSuccess, ...restOptions } = options || {};
  return useMutation({
    ...restOptions,
    mutationFn: async ({ invitationId }) => {
      const client = getRpcClient(IdentityService);
      const res = await client.resendInvitation({ invitationId });
      return { success: res.success, message: res.message };
    },
    onSuccess: async (data, variables, context, mutationContext) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["sentInvitations"] }),
        queryClient.invalidateQueries({ queryKey: ["myInvitations"] }),
      ]);
      await onSuccess?.(data, variables, context, mutationContext);
    },
  });
}

export function useMyOrganizationsQuery(
  options?: Partial<UseQueryOptions<UserOrganizationDetail[], Error>>,
) {
  const { isAuthenticated } = useAuth();
  return useQuery<UserOrganizationDetail[], Error>({
    queryKey: ["myOrganizations"],
    queryFn: async () => {
      const client = getRpcClient(IdentityService);
      const res = await client.listMyOrganizations({});
      return res.organizations || [];
    },
    ...options,
    enabled: isAuthenticated && (options?.enabled ?? true),
  });
}
