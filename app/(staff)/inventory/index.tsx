import React, { useMemo } from 'react';
import { View, RefreshControl, StyleSheet, Text } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { ListSkeleton } from '@/components/ui/ListSkeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import { useTabBarHeight } from '@/hooks/useTabBarHeight';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { router } from 'expo-router';
import { getProducts } from '@/services/products';
import { InventoryHeader } from '@/components/inventory/InventoryHeader';
import { ProductCard } from '@/components/inventory/ProductCard';
import { useSearch, localFilter } from '@/hooks/useSearch';
import { Colors } from '@/constants/Colors';
import { Spacing } from '@/constants/Spacing';
import { usePermission } from '@/utils/permissions';

export default function StaffInventory() {
  const tabBarHeight = useTabBarHeight();
  const canViewProducts = usePermission('view_products');
  // The product editor is shared with the owner's tree; these two permissions
  // are what decide whether it's offered here. The screens behind them check
  // again, and the server enforces both independently.
  const canCreateProducts = usePermission('create_product');
  const canEditProducts = usePermission('edit_product');

  const {
    value: searchValue,
    query: searchQuery,
    onChange: onSearchChange,
    onSubmit: onSearchSubmit,
    selectRecent,
    recentSearches,
    clearRecent,
  } = useSearch('staff_inventory');

  const { data, isLoading, isRefetching, refetch } = useQuery({
    queryKey: ['products', searchQuery],
    queryFn: () => getProducts({ search: searchQuery }),
    enabled: canViewProducts,
    // Keep the current results (and the search bar/header) mounted while a
    // new search term loads, instead of the whole screen — including the
    // input the cashier is typing into — dropping to a skeleton.
    placeholderData: keepPreviousData,
  });

  const allProducts = useMemo(() => data?.data || [], [data]);

  const products = useMemo(() => {
    if (!searchQuery) return allProducts;
    return localFilter(allProducts, searchQuery, (p) => [
      p.name,
      p.category,
      p.sku,
      ...(p.variants?.map((v) => v.sku).filter(Boolean) ?? []),
    ]);
  }, [allProducts, searchQuery]);

  if (!canViewProducts) {
    return (
      <View style={styles.center}>
        <Text style={styles.empty}>You do not have permission to view products.</Text>
      </View>
    );
  }

  if (isLoading && allProducts.length === 0) {
    return <ListSkeleton rows={7} showSearch />;
  }

  return (
    <View style={styles.container}>
      <InventoryHeader
        onAddPress={() => router.push('/(staff)/inventory/new')}
        searchValue={searchValue}
        onSearchChange={onSearchChange}
        onSearchSubmit={onSearchSubmit}
        recentSearches={recentSearches}
        onSelectRecent={selectRecent}
        onClearRecent={clearRecent}
        title="Products"
        showAddButton={canCreateProducts}
        productCount={allProducts.length}
      />
      <FlashList
        showsVerticalScrollIndicator={false}
        data={products}
        keyExtractor={(item) => item._id}
        renderItem={({ item }) => (
          <ProductCard
            product={item}
            showCostPrice={false}
            // Only Edit is offered — no delete or stock adjustment handler is
            // passed, so those actions don't render. Cost price stays hidden
            // either way; the server never sends it to a staff role.
            showActions={canEditProducts}
            onEdit={canEditProducts ? () => router.push(`/(staff)/inventory/${item._id}/edit`) : undefined}
          />
        )}
        contentContainerStyle={{ paddingBottom: tabBarHeight + Spacing.lg }}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => { void refetch(); }} tintColor={Colors.primary} />}
        ListEmptyComponent={<EmptyState title="No products found" />}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  empty: { textAlign: 'center', marginTop: Spacing.xl, color: Colors.textSecondary },
});
