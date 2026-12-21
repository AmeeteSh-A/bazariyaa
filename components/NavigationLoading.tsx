'use client';

import { createContext, useContext, useEffect, useState, useTransition, type ReactNode, type ComponentProps } from 'react';
import Link, { useLinkStatus } from 'next/link';
import { useRouter, usePathname } from 'next/navigation';
import { createPortal } from 'react-dom';
import { ProgressBar } from './LoadingUI';

type Router = ReturnType<typeof useRouter>;
type Navigation = { pending: boolean; groceryGrid: boolean; setGroceryGrid: (grid:boolean)=>void; push: Router['push']; refresh: Router['refresh'] };
const NavigationContext = createContext<Navigation|null>(null);

export function NavigationLoadingProvider({children}:{children:ReactNode}) {
  const router = useRouter();
  const pathname = usePathname();
  const [groceryGrid,setGroceryGrid] = useState(false);
  useEffect(()=>{if(!pathname?.startsWith('/grocery'))setGroceryGrid(false);},[pathname]);
  const [pending,startTransition] = useTransition();
  const push:Router['push'] = (href,options)=>startTransition(()=>router.push(href,options));
  const refresh:Router['refresh'] = ()=>startTransition(()=>router.refresh());
  return <NavigationContext.Provider value={{pending,push,refresh,groceryGrid,setGroceryGrid}}>
    {pending&&<ProgressBar fixed/>}{children}
  </NavigationContext.Provider>;
}
export function useNavigationLoading() {
  const navigation=useContext(NavigationContext);
  if(!navigation)throw Error('NavigationLoadingProvider is missing');
  return navigation;
}
// Next.js owns the link navigation; this only observes its pending state.
function LinkProgress() {
  const {pending}=useLinkStatus();
  return pending&&typeof document!=='undefined'?createPortal(<ProgressBar fixed/>,document.body):null;
}
export default function LoadingLink({children,...props}:ComponentProps<typeof Link>) {
  return <Link {...props}>{children}<LinkProgress/></Link>;
}
