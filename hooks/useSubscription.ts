import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { deadlineIsOpen, readShopDeadline } from '@/utils/subscriptionDeadline';
import { getMySubscription } from '@/services/subscription';
import { useAuthStore } from '@/store/authStore';

/**
 * The shop's subscription + derived access state (trialing/active/grace/
 * locked) — drives the trial banner and the paywall lock. Cached and
 * persisted with the react-query cache so an offline relaunch keeps the
 * last-known state instead of locking a paid-up duka out in the field.
 */
export const useSubscription = () => {
  const user = useAuthStore((s) => s.user);
  const query = useQuery({
    queryKey: ['subscription'],
    queryFn: getMySubscription,
    enabled: !!user,
    staleTime: 5 * 60_000,
  });

  const serverAccess = query.data?.data?.access;
  const savedDeadline = readShopDeadline(user?.shop?._id);
  const expiresAt = savedDeadline === undefined ? serverAccess?.expiresAt : savedDeadline;
  const [clock, setClock] = useState(Date.now());
  useEffect(() => {
    const remaining = expiresAt ? Date.parse(expiresAt) - Date.now() : 0;
    const timer = remaining > 0 ? setTimeout(() => setClock(Date.now()), Math.min(remaining, 2_147_000_000)) : undefined;
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') setClock(Date.now());
    });
    return () => {
      clearTimeout(timer);
      appState.remove();
    };
  }, [expiresAt, clock]);
  const canTrade = deadlineIsOpen(expiresAt) && (savedDeadline !== undefined || serverAccess?.canTransact !== false);
  const access = serverAccess
    ? { ...serverAccess, state: !canTrade && serverAccess.expiresAt ? 'locked' as const : serverAccess.state, canTransact: canTrade }
    : undefined;

  const subscription = query.data?.data?.subscription ?? null;
  const plan = subscription?.plan && typeof subscription.plan === 'object' ? subscription.plan : null;

  return {
    subscription,
    /** The populated plan doc (chatLimits, features, pricing, ...) — null while loading or if plan is unpopulated. */
    plan,
    access,
    canTrade,
    deadlineVerified: expiresAt !== undefined,
    expiresAt,
    renewal: query.data?.data?.renewal ?? null,
    isLoading: query.isLoading,
    isError: query.isError,
    refetch: query.refetch,
  };
};

/** Invalidate after trial activation / payment so banner and lock update. */
export const useInvalidateSubscription = () => {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: ['subscription'] });
};
