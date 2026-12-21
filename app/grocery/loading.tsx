'use client';
import { PageSkeleton } from '@/components/LoadingUI';
import { useNavigationLoading } from '@/components/NavigationLoading';

export default function Loading() {
  const {groceryGrid}=useNavigationLoading();
  return <PageSkeleton kind="grocery" grid={groceryGrid}/>;
}
