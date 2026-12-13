import { CartProvider } from '@/components/Cart';
export default function GroceryLayout({ children }: {
    children: React.ReactNode;
}) { return <CartProvider>{children}</CartProvider>; }
