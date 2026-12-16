import 'package:flutter/material.dart';

import '../core/api.dart';
import '../core/format.dart';
import '../core/theme.dart';
import '../widgets/common.dart';

class NotificationsScreen extends StatefulWidget {
  const NotificationsScreen({super.key});
  @override
  State<NotificationsScreen> createState() => _NotificationsScreenState();
}

class _NotificationsScreenState extends State<NotificationsScreen> {
  bool unreadOnly = false;
  final key = GlobalKey<PagedListState>();

  IconData _icon(String? c) => switch (c) {
        'INVENTORY' => Icons.warehouse_rounded,
        'PRODUCTION' => Icons.local_fire_department_rounded,
        'QUALITY' => Icons.verified_rounded,
        'DISPATCH' => Icons.local_shipping_rounded,
        'PURCHASE' => Icons.receipt_long_rounded,
        'HR' => Icons.groups_rounded,
        'SYSTEM' => Icons.settings_rounded,
        _ => Icons.notifications_rounded,
      };

  Color _sev(String? s) => switch (s) { 'CRITICAL' || 'ERROR' => bad, 'WARNING' => warn, 'SUCCESS' => good, _ => info };

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('Notifications'), actions: [
          TextButton.icon(
            icon: const Icon(Icons.done_all_rounded), label: const Text('Read all'),
            onPressed: () async {
              try {
                await Api.i.post('/notifications/read-all');
                key.currentState?.reload();
                if (context.mounted) toast(context, 'All marked as read');
              } catch (e) {
                if (context.mounted) toast(context, errorText(e), error: true);
              }
            },
          ),
        ]),
        body: PagedList(
          key: key,
          path: '/notifications',
          params: {'unread': unreadOnly ? 'true' : null},
          emptyTitle: unreadOnly ? 'No unread notifications' : 'No notifications',
          header: Padding(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
            child: Row(children: [
              ChoiceChip(label: const Text('All'), showCheckmark: false, selected: !unreadOnly, onSelected: (_) => setState(() => unreadOnly = false)),
              const SizedBox(width: 6),
              ChoiceChip(label: const Text('Unread'), showCheckmark: false, selected: unreadOnly, onSelected: (_) => setState(() => unreadOnly = true)),
            ]),
          ),
          itemBuilder: (ctx, n, reload) {
            final unread = n['readAt'] == null;
            final c = _sev(n['severity']?.toString());
            return Dismissible(
              key: ValueKey(n['id']),
              direction: unread ? DismissDirection.endToStart : DismissDirection.none,
              background: Container(
                alignment: Alignment.centerRight, padding: const EdgeInsets.only(right: 20),
                decoration: BoxDecoration(color: good.withValues(alpha: 0.15), borderRadius: BorderRadius.circular(16)),
                child: const Icon(Icons.mark_email_read_rounded, color: good),
              ),
              confirmDismiss: (_) async {
                await Api.i.post('/notifications/read', {'ids': [n['id']]});
                reload();
                return false;
              },
              child: Card(
                color: unread ? Color.alphaBlend(c.withValues(alpha: 0.06), ctx.cs.surface) : null,
                child: InkWell(
                  borderRadius: BorderRadius.circular(16),
                  onTap: unread ? () async { await Api.i.post('/notifications/read', {'ids': [n['id']]}); reload(); } : null,
                  child: Padding(
                    padding: const EdgeInsets.all(14),
                    child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Container(
                        width: 40, height: 40,
                        decoration: BoxDecoration(color: c.withValues(alpha: 0.14), borderRadius: BorderRadius.circular(12)),
                        child: Icon(_icon(n['category']?.toString()), color: c, size: 21),
                      ),
                      const SizedBox(width: 12),
                      Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Row(children: [
                          Expanded(child: Text(n['title'].toString(), style: TextStyle(fontWeight: unread ? FontWeight.w800 : FontWeight.w600))),
                          if (unread) Container(width: 8, height: 8, decoration: BoxDecoration(color: c, shape: BoxShape.circle)),
                        ]),
                        if (n['message'] != null) Padding(padding: const EdgeInsets.only(top: 3), child: Text(n['message'].toString(), style: const TextStyle(fontSize: 13))),
                        const SizedBox(height: 4),
                        Text('${titleCase(n['category'])} · ${ago(n['createdAt'])}', style: TextStyle(fontSize: 11.5, color: ctx.cs.onSurfaceVariant)),
                      ])),
                    ]),
                  ),
                ),
              ),
            );
          },
        ),
      );
}
