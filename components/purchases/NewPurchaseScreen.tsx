import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, FlatList, RefreshControl } from 'react-native';
import { AnimatedPressable } from '@/components/ui/AnimatedPressable';
import { usePreventRemove } from 'expo-router';
import { router } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useAlert } from '@/context/AlertContext';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuthStore, type AuthState } from '@/store/authStore';
import { usePermission } from '@/utils/permissions';
import { purchasingBasePath } from '@/utils/purchasingRoutes';
import { EmptyState } from '@/components/ui/EmptyState';
import { getProducts, type Product } from '@/services/products';
import { createPurchase, type CreatePurchaseData, type PurchaseCostCategory } from '@/services/purchases';
import { ProductCard } from '@/components/inventory/ProductCard';
import { ContextualSearchBar } from '@/components/ui/ContextualSearchBar';
import { useSearch } from '@/hooks/useSearch';
import {
  usePurchaseCartStore,
  purchaseCartKey,
  type PurchaseCartEntry,
} from '@/store/purchaseCartStore';
import { ProductEntrySheet, type ProductEntryLine } from '@/components/purchases/ProductEntrySheet';
import { PurchaseCartItem } from '@/components/purchases/PurchaseCartItem';
import { AdditionalCostsCard } from '@/components/purchases/AdditionalCostsCard';
import { PurchaseSummaryBar } from '@/components/purchases/PurchaseSummaryBar';
import { SupplierPickerSheet } from '@/components/purchases/SupplierPickerSheet';
import { PurchaseConfirmationSheet } from '@/components/purchases/PurchaseConfirmationSheet';
import { PaymentMethodSelector } from '@/components/ui/PaymentMethodSelector';
import { isOfflineQueued, mutationErrorMessage } from '@/utils/errors';
import { randomUUID } from '@/utils/uuid';
import { Colors } from '@/constants/Colors';
import { Typography } from '@/constants/Typography';
import { Spacing } from '@/constants/Spacing';
import { BorderRadius } from '@/constants/BorderRadius';
import { posthog } from '@/services/posthog';

/** Bundles/services carry no purchasable stock of their own — hidden from the picker. */
const EXCLUDE_TYPES = 'bundle,service';

export function NewPurchaseScreen() {
  const role = useAuthStore((s: AuthState) => s.user?.role);
  const userName = useAuthStore((s: AuthState) => s.user?.name) ?? 'You';
  const base = purchasingBasePath(role);
  const canCreate = usePermission('create_purchases');
  const { toast, alert } = useAlert();
  const queryClient = useQueryClient();


  const {
    supplier, items, additionalCosts, paymentMethod,
    setSupplier, setPaymentMethod, addItem, updateItem, removeItem,
    addCost, updateCost, removeCost, clear,
  } = usePurchaseCartStore();

  const [supplierSheetVisible, setSupplierSheetVisible] = useState(false);
  const [entrySheetVisible, setEntrySheetVisible] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<PurchaseCartEntry | Product | null>(null);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [confirmVisible, setConfirmVisible] = useState(false);

  const {
    value: search, query: searchQuery, onChange: setSearch, onSubmit: onSearchSubmit,
    selectRecent, recentSearches, clearRecent,
  } = useSearch('purchase_products');

  // The search term is part of the query key, so a new search starts its own
  // paging — no page number to keep in step with it, and none of the wasted
  // page-N-of-the-new-term request that the derived-page dance existed to
  // avoid.
  const {
    data: productsData,
    refetch: refetchProducts,
    fetchNextPage: fetchMoreProducts,
    hasNextPage: hasMoreProducts,
    isFetchingNextPage: loadingMoreProducts,
  } = useInfiniteQuery({
    // 'paged' namespaces the infinite cache entry away from the plain
    // useQuery consumers of the same entity. React Query keeps ONE entry per
    // key, and an infinite query stores { pages, pageParams } where a plain
    // one stores the response itself — sharing a key makes whichever ran last
    // hand the other a shape it cannot read. Prefix invalidation on
    // ['<entity>'] still matches this.
    queryKey: ['products', 'paged', searchQuery, EXCLUDE_TYPES],
    queryFn: ({ pageParam }) =>
      getProducts({ search: searchQuery, page: pageParam, limit: 10, excludeTypes: EXCLUDE_TYPES }),
    enabled: canCreate,
    initialPageParam: 1,
    getNextPageParam: (last) =>
      last.pagination.page < last.pagination.pages ? last.pagination.page + 1 : undefined,
  });
  // Server already hides bundle/service; this only catches the rarer
  // untracked-inventory case, which isn't a distinct productType to filter on.
  const products = useMemo(
    () => (productsData?.pages.flatMap((page) => page.data) ?? []).filter((p) => p.trackInventory !== false),
    [productsData],
  );

  const [pullRefreshing, setPullRefreshing] = useState(false);
  const onPullRefresh = async () => {
    setPullRefreshing(true);
    try {
      await refetchProducts();
    } finally {
      setPullRefreshing(false);
    }
  };

  // Guard against losing an in-progress purchase — fires on the header back
  // button, Android hardware back, and any programmatic pop of this screen.
  const disableRemovalPrevention = usePreventRemove(items.length > 0 || !!supplier, ({ repeat }) => {
      alert({
        type: 'confirm',
        title: 'Discard Purchase?',
        message: 'You have products in this purchase. Leaving now will discard everything you\'ve entered.',
        buttons: [
          { label: 'Stay', variant: 'ghost' },
          {
            label: 'Discard',
            variant: 'danger',
            onPress: () => {
              clear();
              repeat();
            },
          },
        ],
      });
  });

  const createMutation = useMutation({
    networkMode: 'always',
    mutationFn: createPurchase,
    onSuccess: (data, submitted) => {
      posthog?.capture('purchase_recorded', {
        payment_method: submitted.paymentMethod ?? 'cash',
        item_count: submitted.items.length,
        additional_cost_count: (submitted.additionalCosts ?? []).length,
      });
      queryClient.invalidateQueries({ queryKey: ['purchases'] });
      queryClient.invalidateQueries({ queryKey: ['purchaseStats'] });
      queryClient.invalidateQueries({ queryKey: ['products'] });
      clear();
      setConfirmVisible(false);
      toast({ type: 'success', message: data.message || 'Purchase recorded and stock updated.' });
      disableRemovalPrevention();
      router.replace(base as never);
    },
    onError: (error: any, submitted) => {
      if (isOfflineQueued(error)) {
        posthog?.capture('purchase_recorded', {
          payment_method: submitted.paymentMethod ?? 'cash',
          item_count: submitted.items.length,
          additional_cost_count: (submitted.additionalCosts ?? []).length,
          saved_offline: true,
        });
        clear();
        setConfirmVisible(false);
        toast({ type: 'info', message: 'Purchase saved offline. Will sync when connected.' });
        disableRemovalPrevention();
      router.replace(base as never);
        return;
      }
      toast({ type: 'error', message: mutationErrorMessage(error, 'Could not save this purchase.') });
    },
  });

  const handleProductPress = (product: Product) => {
    if (product.productType === 'configurable' && !product.variants?.length) {
      toast({ type: 'warning', message: `${product.name} has no variants configured yet` });
      return;
    }
    setSelectedProduct(product);
    setEditingKey(null);
    setEntrySheetVisible(true);
  };

  const handleEditCartItem = (item: PurchaseCartEntry) => {
    setSelectedProduct(item);
    setEditingKey(purchaseCartKey(item));
    setEntrySheetVisible(true);
  };

  const closeEntrySheet = () => {
    setEntrySheetVisible(false);
    setSelectedProduct(null);
    setEditingKey(null);
  };

  const handleEntryConfirm = (line: ProductEntryLine) => {
    if (!selectedProduct) return;
    const key = `${selectedProduct._id}:${line.variantId ?? ''}`;

    if (editingKey) {
      updateItem(editingKey, {
        cartQuantity: line.quantity,
        cartUnitCost: line.unitCost,
        cartTotalCost: line.totalCost,
        cartVariantId: line.variantId,
        cartVariantName: line.variantName,
      });
      closeEntrySheet();
      return;
    }

    // Re-adding a product/variant already in the cart edits that line in
    // place instead of creating a confusing duplicate row.
    const existing = items.find((i) => purchaseCartKey(i) === key);
    if (existing) {
      updateItem(key, {
        cartQuantity: line.quantity,
        cartUnitCost: line.unitCost,
        cartTotalCost: line.totalCost,
        cartVariantId: line.variantId,
        cartVariantName: line.variantName,
      });
    } else {
      addItem({
        ...(selectedProduct as Product),
        cartQuantity: line.quantity,
        cartUnitCost: line.unitCost,
        cartTotalCost: line.totalCost,
        cartVariantId: line.variantId,
        cartVariantName: line.variantName,
      });
    }
    closeEntrySheet();
  };

  const productsTotal = items.reduce((sum, i) => sum + i.cartTotalCost, 0);
  const additionalCostsTotal = additionalCosts.reduce((sum, c) => sum + c.amount, 0);
  const grandTotal = productsTotal + additionalCostsTotal;
  const totalQuantity = items.reduce((sum, i) => sum + i.cartQuantity, 0);

  const buildPayload = (): CreatePurchaseData => ({
    ...(supplier?.supplierId ? { supplierId: supplier.supplierId } : {}),
    ...(supplier?.supplierName ? { supplierName: supplier.supplierName } : {}),
    items: items.map((i) => ({
      productId: i._id,
      quantity: i.cartQuantity,
      unitCost: i.cartUnitCost,
      ...(i.cartVariantId ? { variantId: i.cartVariantId } : {}),
    })),
    additionalCosts: additionalCosts.map((c) => ({
      category: c.category as PurchaseCostCategory,
      ...(c.description ? { description: c.description } : {}),
      amount: c.amount,
      ...(c.notes ? { notes: c.notes } : {}),
    })),
    paymentMethod,
  });

  const handleConfirmSave = () => {
    createMutation.mutate(buildPayload());
  };

  if (!canCreate) {
    return (
      <View style={styles.center}>
        <Ionicons name="lock-closed-outline" size={48} color={Colors.textTertiary} />
        <Text style={styles.restrictedText}>You do not have permission to create purchases.</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <AnimatedPressable style={styles.supplierRow} onPress={() => setSupplierSheetVisible(true)}>
        <View style={styles.supplierIconWrap}>
          <Ionicons name="business-outline" size={16} color={Colors.primary} />
        </View>
        <View style={styles.supplierText}>
          <Text style={styles.supplierLabel}>Supplier</Text>
          <Text style={styles.supplierValue} numberOfLines={1}>
            {supplier ? supplier.supplierName : 'No supplier selected'}
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={16} color={Colors.textTertiary} />
      </AnimatedPressable>

      <ContextualSearchBar
        value={search}
        onChangeText={setSearch}
        onSubmit={onSearchSubmit}
        recentSearches={recentSearches}
        onSelectRecent={selectRecent}
        onClearRecent={clearRecent}
        placeholder="Search products…"
        style={styles.searchBar}
      />

      <FlatList
        showsVerticalScrollIndicator={false}
        data={products}
        keyExtractor={(item) => item._id}
        renderItem={({ item, index }) => (
          <ProductCard
            product={item}
            showCostPrice
            showActions={false}
            isLast={index === products.length - 1}
            onPress={() => handleProductPress(item)}
          />
        )}
        contentContainerStyle={styles.listContent}
        // More of the catalogue arrives as the buyer scrolls.
        onEndReached={() => { if (hasMoreProducts && !loadingMoreProducts) fetchMoreProducts(); }}
        onEndReachedThreshold={0.5}
        refreshControl={<RefreshControl refreshing={pullRefreshing} onRefresh={onPullRefresh} tintColor={Colors.primary} />}
        ListEmptyComponent={<EmptyState title="No products found" subtitle="Try a different search term." />}
        ListHeaderComponent={
          <View>
            {items.length > 0 && (
              <View style={styles.cartSection}>
                <Text style={styles.sectionTitle}>Products in this Purchase</Text>
                {items.map((item) => (
                  <PurchaseCartItem
                    key={purchaseCartKey(item)}
                    item={item}
                    onEdit={() => handleEditCartItem(item)}
                    onRemove={() => removeItem(purchaseCartKey(item))}
                  />
                ))}
              </View>
            )}

            {items.length > 0 && (
              <AdditionalCostsCard
                costs={additionalCosts}
                onAdd={(cost) => addCost({ ...cost, key: randomUUID() })}
                onUpdate={(key, cost) => updateCost(key, cost)}
                onRemove={(key) => removeCost(key)}
              />
            )}

            {items.length > 0 && (
              <View style={styles.paymentMethodCard}>
                <PaymentMethodSelector
                  value={paymentMethod}
                  onChange={setPaymentMethod}
                  label="How did you pay?"
                />
              </View>
            )}

            {items.length > 0 && (
              <PurchaseSummaryBar
                productsTotal={productsTotal}
                additionalCostsTotal={additionalCostsTotal}
                grandTotal={grandTotal}
                totalQuantity={totalQuantity}
                onReview={() => setConfirmVisible(true)}
              />
            )}

          </View>
        }
      />

      <SupplierPickerSheet
        visible={supplierSheetVisible}
        onClose={() => setSupplierSheetVisible(false)}
        onSelect={(selection) => setSupplier(selection)}
      />

      <ProductEntrySheet
        visible={entrySheetVisible}
        onClose={closeEntrySheet}
        onConfirm={handleEntryConfirm}
        product={selectedProduct}
        initial={
          editingKey && selectedProduct && 'cartQuantity' in selectedProduct
            ? {
                quantity: (selectedProduct as PurchaseCartEntry).cartQuantity,
                unitCost: (selectedProduct as PurchaseCartEntry).cartUnitCost,
                totalCost: (selectedProduct as PurchaseCartEntry).cartTotalCost,
                variantId: (selectedProduct as PurchaseCartEntry).cartVariantId,
              }
            : undefined
        }
      />

      <PurchaseConfirmationSheet
        visible={confirmVisible}
        onClose={() => setConfirmVisible(false)}
        onConfirm={handleConfirmSave}
        loading={createMutation.isPending}
        supplierName={supplier?.supplierName ?? ''}
        productCount={items.length}
        totalQuantity={totalQuantity}
        grandTotal={grandTotal}
        paymentMethod={paymentMethod}
        staffName={userName}
        date={new Date()}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: Spacing.xl, backgroundColor: Colors.background },
  restrictedText: { marginTop: Spacing.md, color: Colors.textSecondary, fontSize: Typography.size.body, textAlign: 'center' },

  supplierRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginHorizontal: Spacing.lg,
    marginTop: Spacing.md,
    marginBottom: Spacing.sm,
    padding: Spacing.sm,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  supplierIconWrap: { width: 32, height: 32, borderRadius: 10, backgroundColor: Colors.primarySubtle, alignItems: 'center', justifyContent: 'center' },
  supplierText: { flex: 1 },
  supplierLabel: { fontSize: Typography.size.caption, color: Colors.textSecondary },
  supplierValue: { fontSize: Typography.size.small, fontFamily: Typography.fontFamilySemiBold, color: Colors.textPrimary, marginTop: 1 },

  searchBar: { marginHorizontal: Spacing.lg, marginBottom: Spacing.sm },

  listContent: { paddingBottom: Spacing.xl },

  cartSection: {
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.md,
    marginBottom: Spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: Colors.divider,
  },
  sectionTitle: { fontSize: Typography.size.body, fontFamily: Typography.fontFamilySemiBold, marginBottom: Spacing.sm, color: Colors.textPrimary },

  paymentMethodCard: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.md,
    marginHorizontal: Spacing.lg,
    marginBottom: Spacing.md,
  },
});
