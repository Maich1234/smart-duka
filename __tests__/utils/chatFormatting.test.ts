import { Children, isValidElement, type ReactNode } from 'react';
import formatChatText from '@/components/chat/formatChatText';
import { Typography } from '@/constants/Typography';

jest.mock('react-native', () => ({
  Platform: { OS: 'android' },
  StyleSheet: { create: (styles: unknown) => styles },
  Text: 'Text',
  View: 'View',
}));

interface Props {
  children?: ReactNode;
  accessibilityRole?: string;
  style?: { fontFamily?: string; fontStyle?: string }[];
}

function elements(node: ReactNode): Props[] {
  if (!isValidElement<Props>(node)) return [];
  return [node.props, ...Children.toArray(node.props.children).flatMap(elements)];
}

function visibleText(node: ReactNode): string {
  if (!isValidElement<Props>(node)) return String(node ?? '');
  return Children.toArray(node.props.children).map(visibleText).join('');
}

test('formats a business summary with a heading, emphasis, a quote and original list numbers', () => {
  const reply = formatChatText('## Sales today\n**KES 4,200** across _six_ sales.\n> Check low stock.\n3. Order milk');
  expect(visibleText(reply)).toBe('Sales todayKES 4,200 across six sales.Check low stock.3.Order milk');
  const nodes = elements(reply);
  expect(nodes.some(p => p.accessibilityRole === 'header')).toBe(true);
  expect(nodes.find(p => p.children === 'KES 4,200')?.style).toContainEqual(expect.objectContaining({ fontFamily: Typography.fontFamilySemiBold }));
  expect(nodes.find(p => p.children === 'six')?.style).toContainEqual(expect.objectContaining({ fontStyle: 'italic' }));
});

test('preserves product identifiers, inline code, escaped stars and incomplete formatting', () => {
  const reply = formatChatText('UHT_MILK_500ML `**SKU**` \\*sale\\* **unfinished');
  expect(visibleText(reply)).toBe('UHT_MILK_500ML **SKU** *sale* **unfinished');
});
