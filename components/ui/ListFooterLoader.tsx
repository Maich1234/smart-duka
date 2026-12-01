import React from 'react';
import { LoadingState } from '@/components/ui/LoadingState';

export function ListFooterLoader({ loading }: { loading: boolean }) {
  return loading ? <LoadingState fullscreen={false} size={36} /> : null;
}
