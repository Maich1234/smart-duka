import React, { useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ListSkeleton } from '@/components/ui/ListSkeleton';
import { useAlert } from '@/context/AlertContext';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { getProducts, getProductCategories, createProduct } from '@/services/products';
import { getShopConfig } from '@/services/shop';
import { Screen } from '@/components/ui/Screen';
import { ProductForm, type ProductFormData } from '@/components/inventory/ProductForm';
import { buildProductPayload, EMPTY_PRODUCT_FORM } from './productPayload';
import { useAuthStore, type AuthState } from '@/store/authStore';
import { isOfflineQueued, mutationErrorMessage } from '@/utils/errors';
import { posthog } from '@/services/posthog';

// Stable reference so ProductForm's categoryOptions memo isn't invalidated by
// a fresh `[]` on every render while the categories query is still loading.
const EMPTY_CATEGORIES: string[] = [];

/**
 * Create a product. Mounted under both role trees — owners always, and staff
 * holding `create_product`. Reached from several places (Home, the Inventory
 * tab, the scanner's unknown-barcode panel, POS's empty state); by default it
 * lands on the Inventory list afterwards regardless of origin (`router.back()`
 * alone used to return to whichever *tab* you came from, e.g. Home, rather
 * than the list holding the new product). The scanner and POS pass
 * `returnTo=back` because for those two flows returning to the mid-task
 * screen the owner was on is correct.
 */
export function NewProductScreen() {
  // Set when reached from the scanner's unknown-barcode panel — prefills the
  // code so the cashier/owner never has to type what was just scanned.
  const { barcode: scannedBarcode, returnTo, productName } = useLocalSearchParams<{
    barcode?: string;
    returnTo?: string;
    productName?: string;
  }>();
  const user = useAuthStore((s: AuthState) => s.user);
  const draftKey = user
    ? JSON.stringify(['product-draft-v1', user.shop._id, user._id, scannedBarcode ?? ''])
    : undefined;

  return <NewProductForm key={draftKey} draftKey={draftKey} scannedBarcode={scannedBarcode} returnTo={returnTo} productName={productName} isOwner={user?.role === 'owner'} />;
}

function NewProductForm({ draftKey, scannedBarcode, returnTo, productName, isOwner }: {
  draftKey?: string;
  scannedBarcode?: string;
  returnTo?: string;
  productName?: string;
  isOwner: boolean;
}) {
  const queryClient = useQueryClient();
  const blankForm = useMemo(
    () => ({ ...EMPTY_PRODUCT_FORM, barcode: scannedBarcode ?? '', name: productName?.trim() ?? '' }),
    [productName, scannedBarcode],
  );
  const [form, setForm] = useState<ProductFormData>(blankForm);
  const [draftReady, setDraftReady] = useState(!draftKey);
  const writes = useRef(Promise.resolve());
  const { toast } = useAlert();

  useEffect(() => {
    if (!draftKey) return;
    let active = true;
    void AsyncStorage.getItem(draftKey).then((value) => {
      if (!active || !value) return;
      setForm({ ...blankForm, ...JSON.parse(value) });
    }).catch(() => {}).finally(() => {
      if (active) setDraftReady(true);
    });
    return () => { active = false; };
  }, [blankForm, draftKey]);

  const saveDraft = (next: ProductFormData | null) => {
    if (!draftKey) return writes.current;
    writes.current = writes.current.catch(() => {}).then(() =>
      next ? AsyncStorage.setItem(draftKey, JSON.stringify(next)) : AsyncStorage.removeItem(draftKey),
    );
    return writes.current;
  };

  const changeForm = (next: ProductFormData) => {
    setForm(next);
    void saveDraft(next).catch(() => {});
  };

  const keepDraft = () => {
    void saveDraft(form).then(() => router.back()).catch(() => {
      toast({ type: 'error', message: 'Could not save the draft. Your changes are still open.' });
    });
  };

  const resetForm = async () => {
    await saveDraft(null);
    setForm(blankForm);
  };
  const clearAfterSave = () => resetForm().catch(() => {
    toast({ type: 'error', message: 'Product was saved. The draft could not be cleared.' });
  });
  const leaveAfterSave = () =>
    returnTo === 'back' ? router.back() : router.replace(isOwner ? '/(owner)/inventory' : '/(staff)/inventory');
  // Commission and variants stay owner-only. Cost price is different on a
  // create: the server requires it and there is no stored value to damage,
  // so staff enter it like anyone else.
  const marginAccess = { canManageMargins: isOwner, canSetCostPrice: true };

  const { data } = useQuery({
    queryKey: ['products', ''],
    queryFn: () => getProducts({ search: '' }),
  });
  const { data: shopData } = useQuery({ queryKey: ['shop'], queryFn: getShopConfig });
  const currency = shopData?.data?.currency ?? 'KES';
  const availableProducts = (data?.data || []).filter((p) =>
    ['standard', 'variable', 'weighted', 'refillable'].includes(p.productType)
  );
  const { data: categoriesData } = useQuery({ queryKey: ['productCategories'], queryFn: getProductCategories });
  const categories = categoriesData?.data ?? EMPTY_CATEGORIES;

  const createMutation = useMutation({
    networkMode: 'always',
    mutationFn: createProduct,
    onSuccess: async (data, submitted) => {
      posthog?.capture('product_created', {
        product_type: submitted.productType ?? 'standard',
        tracks_inventory: submitted.trackInventory ?? false,
      });
      queryClient.invalidateQueries({ queryKey: ['products'] });
      queryClient.invalidateQueries({ queryKey: ['priceHealth'] });
      queryClient.invalidateQueries({ queryKey: ['aiInsight'] });
      // A brand-new category typed on this product should be selectable the
      // next time someone opens this picker, not just after a manual refresh.
      queryClient.invalidateQueries({ queryKey: ['productCategories'] });
      toast({ type: 'success', message: `${data.data.name} added to your inventory` });
      await clearAfterSave();
      leaveAfterSave();
    },
    onError: async (error: any, submitted) => {
      if (isOfflineQueued(error)) {
        posthog?.capture('product_created', {
          product_type: submitted.productType ?? 'standard',
          tracks_inventory: submitted.trackInventory ?? false,
          saved_offline: true,
        });
        await clearAfterSave();
        leaveAfterSave();
        toast({ type: 'info', message: 'Product saved offline. Will sync when connected.' });
        return;
      }
      toast({ type: 'error', message: mutationErrorMessage(error, 'Creation failed') });
    },
  });

  // ProductForm validates required fields itself (highlighting the specific
  // field and scrolling to it) and only calls onSave once the form is valid.
  const handleSave = () => createMutation.mutate(buildProductPayload(form, marginAccess));

  // No bottom safe-area edge: the tab bar is absolutely positioned over that
  // strip, and ProductForm pads its scroll content past it instead.
  return (
    <Screen scroll={false} padded={false} edges={['top', 'left', 'right']}>
      {draftReady ? <ProductForm
        form={form}
        setForm={changeForm}
        initialForm={blankForm}
        onKeepDraft={draftKey ? keepDraft : undefined}
        onSave={handleSave}
        onCancel={() => {
          void resetForm().then(() => router.back()).catch(() => {
            toast({ type: 'error', message: 'Could not discard the draft. Your changes are still open.' });
          });
        }}
        isEditing={false}
        loading={createMutation.isPending}
        availableProducts={availableProducts}
        categories={categories}
        currency={currency}
        canManageMargins={marginAccess.canManageMargins}
        canSetCostPrice={marginAccess.canSetCostPrice}
        barcodePrefilled={!!scannedBarcode}
      /> : <ListSkeleton rows={3} label="Loading product draft" />}
    </Screen>
  );
}
