import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:gpt_markdown/gpt_markdown.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../core/api.dart';
import '../core/auth.dart';
import '../core/format.dart';
import '../core/theme.dart';
import '../widgets/common.dart';

class _Msg {
  String role; // user | assistant | error
  String content;
  DateTime at;
  List sources;
  _Msg(this.role, this.content, {DateTime? at, this.sources = const []}) : at = at ?? DateTime.now();
  Map toJson() => {'role': role, 'content': content, 'at': at.toIso8601String(), 'sources': sources};
  static _Msg from(Map m) => _Msg(m['role'], m['content'], at: DateTime.tryParse('${m['at']}'), sources: (m['sources'] as List?) ?? const []);
}

class _Chat {
  final String id;
  String title;
  DateTime updated;
  List<_Msg> messages;
  _Chat(this.id, this.title, this.updated, this.messages);
  Map toJson() => {'id': id, 'title': title, 'updated': updated.toIso8601String(), 'messages': messages.map((m) => m.toJson()).toList()};
  static _Chat from(Map m) => _Chat(m['id'], m['title'], DateTime.tryParse('${m['updated']}') ?? DateTime.now(), [for (final x in (m['messages'] as List)) _Msg.from(x)]);
}

/// Ask AI — chats are saved on this phone, per user. Edit / resend / delete / copy / regenerate like the web panel.
class AiScreen extends StatefulWidget {
  final bool root;
  const AiScreen({super.key, this.root = false});
  @override
  State<AiScreen> createState() => _AiScreenState();
}

class _AiScreenState extends State<AiScreen> {
  final input = TextEditingController();
  final scroll = ScrollController();
  final focus = FocusNode();
  List<_Chat> chats = [];
  _Chat? chat;
  List<String> suggestions = [];
  Map? status;
  CancelToken? cancel;
  int? editing; // index of user message being edited
  bool get busy => cancel != null;

  String get _key => 'erp.ai.chats.${context.read<Auth>().user?.id}';

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final p = await SharedPreferences.getInstance();
    final raw = p.getString(_key);
    if (raw != null) {
      try { chats = [for (final c in jsonDecode(raw) as List) _Chat.from(c)]; } catch (_) {}
    }
    chats.sort((a, b) => b.updated.compareTo(a.updated));
    setState(() {});
    try {
      final r = await Future.wait([Api.i.get('/ai/status'), Api.i.get('/ai/suggestions')]);
      if (mounted) setState(() { status = r[0] as Map; suggestions = (r[1] as List).map((e) => '$e').toList(); });
    } catch (e) {
      if (mounted) setState(() => status = {'enabled': false, 'error': errorText(e)});
    }
  }

  Future<void> _save() async {
    final p = await SharedPreferences.getInstance();
    await p.setString(_key, jsonEncode(chats.take(50).map((c) => c.toJson()).toList()));
  }

  void _toEnd() => WidgetsBinding.instance.addPostFrameCallback((_) {
        if (scroll.hasClients) scroll.animateTo(scroll.position.maxScrollExtent + 200, duration: const Duration(milliseconds: 350), curve: Curves.easeOut);
      });

  Future<void> _ask(String q) async {
    q = q.trim();
    if (q.isEmpty || busy) return;
    tap(context);
    if (chat == null) {
      chat = _Chat(DateTime.now().microsecondsSinceEpoch.toString(), q.length > 48 ? '${q.substring(0, 48)}…' : q, DateTime.now(), []);
      chats.insert(0, chat!);
    }
    chat!.messages.add(_Msg('user', q));
    input.clear();
    await _answer();
  }

  /// Asks the server for an answer to the last user message.
  Future<void> _answer() async {
    final c = chat!;
    final msgs = c.messages;
    final q = msgs.last.content;
    final history = [
      for (final m in msgs.take(msgs.length - 1).where((m) => m.role != 'error')) {'role': m.role, 'content': m.content},
    ];
    final ct = CancelToken();
    setState(() => cancel = ct);
    _toEnd();
    try {
      final r = await Api.i.post('/ai/chat', {'question': q, 'history': history.length > 20 ? history.sublist(history.length - 20) : history}, ct);
      msgs.add(_Msg('assistant', (r['answer'] ?? '').toString(), sources: (r['sources'] as List?) ?? const []));
    } catch (e) {
      if (!(e is DioException && CancelToken.isCancel(e))) msgs.add(_Msg('error', errorText(e)));
    }
    c.updated = DateTime.now();
    if (mounted) setState(() => cancel = null);
    _save();
    _toEnd();
  }

  void _stop() { cancel?.cancel(); setState(() => cancel = null); }

  void _newChat() { if (busy) _stop(); setState(() { chat = null; editing = null; }); }

  // ── message actions ──
  void _copy(String t) { Clipboard.setData(ClipboardData(text: t)); toast(context, 'Copied'); }

  void _edit(int i) { setState(() => editing = i); input.text = chat!.messages[i].content; focus.requestFocus(); }

  Future<void> _saveEdit() async {
    final i = editing!;
    final t = input.text.trim();
    if (t.isEmpty) return;
    setState(() { chat!.messages.removeRange(i, chat!.messages.length); editing = null; });
    chat!.messages.add(_Msg('user', t));
    input.clear();
    await _answer();
  }

  Future<void> _resend(int i) async {
    if (busy) return;
    final t = chat!.messages[i].content;
    chat!.messages.add(_Msg('user', t));
    await _answer();
  }

  Future<void> _regenerate(int i) async {
    if (busy) return;
    setState(() => chat!.messages.removeRange(i, chat!.messages.length));
    await _answer();
  }

  void _deleteTurn(int i) {
    final m = chat!.messages;
    setState(() {
      if (m[i].role == 'user') {
        final end = i + 1 < m.length && m[i + 1].role != 'user' ? i + 2 : i + 1;
        m.removeRange(i, end);
      } else {
        m.removeAt(i);
      }
    });
    _save();
  }

  void _actions(int i) {
    final m = chat!.messages[i];
    final isUser = m.role == 'user';
    showModalBottomSheet(
      context: context, useSafeArea: true,
      builder: (c) => SafeArea(
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          ListTile(leading: const Icon(Icons.copy_rounded), title: const Text('Copy'), onTap: () { Navigator.pop(c); _copy(m.content); }),
          if (isUser) ListTile(leading: const Icon(Icons.edit_rounded), title: const Text('Edit & send again'), subtitle: const Text('Later messages are replaced'), onTap: () { Navigator.pop(c); _edit(i); }),
          if (isUser) ListTile(leading: const Icon(Icons.replay_rounded), title: const Text('Send again'), onTap: () { Navigator.pop(c); _resend(i); }),
          if (!isUser) ListTile(leading: const Icon(Icons.autorenew_rounded), title: const Text('Regenerate answer'), onTap: () { Navigator.pop(c); _regenerate(i); }),
          ListTile(
            leading: const Icon(Icons.delete_outline_rounded, color: bad),
            title: Text(isUser ? 'Delete question and answer' : 'Delete answer', style: const TextStyle(color: bad)),
            onTap: () { Navigator.pop(c); _deleteTurn(i); },
          ),
        ]),
      ),
    );
  }

  // ── chat list ──
  void _history() {
    showModalBottomSheet(
      context: context, isScrollControlled: true, useSafeArea: true,
      builder: (c) => StatefulBuilder(builder: (c, set) {
        String group(DateTime d) {
          final t = DateTime.now();
          final days = DateTime(t.year, t.month, t.day).difference(DateTime(d.year, d.month, d.day)).inDays;
          return days == 0 ? 'Today' : days == 1 ? 'Yesterday' : days < 7 ? 'Last 7 days' : 'Older';
        }
        String? last;
        return DraggableScrollableSheet(
          expand: false, initialChildSize: 0.7, maxChildSize: 0.95,
          builder: (c, sc) => ListView(controller: sc, children: [
            ListTile(
              leading: const Icon(Icons.add_comment_rounded), title: const Text('New chat', style: TextStyle(fontWeight: FontWeight.w700)),
              onTap: () { Navigator.pop(c); _newChat(); },
            ),
            if (chats.isEmpty) const EmptyView(title: 'No saved chats', icon: Icons.forum_outlined),
            for (final ch in chats) ...[
              if (group(ch.updated) != last) Builder(builder: (_) {
                last = group(ch.updated);
                return Padding(padding: const EdgeInsets.fromLTRB(20, 12, 20, 4), child: Text(last!, style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: context.cs.onSurfaceVariant)));
              }),
              ListTile(
                selected: ch == chat,
                title: Text(ch.title, maxLines: 1, overflow: TextOverflow.ellipsis),
                subtitle: Text('${ch.messages.where((m) => m.role == 'user').length} questions · ${ago(ch.updated)}'),
                onTap: () { Navigator.pop(c); setState(() { chat = ch; editing = null; }); _toEnd(); },
                trailing: PopupMenuButton<String>(
                  onSelected: (v) async {
                    if (v == 'rename') {
                      final ctl = TextEditingController(text: ch.title);
                      final t = await showDialog<String>(context: c, builder: (d) => AlertDialog(
                            title: const Text('Rename chat'), content: TextField(controller: ctl, autofocus: true),
                            actions: [TextButton(onPressed: () => Navigator.pop(d), child: const Text('Cancel')), FilledButton(onPressed: () => Navigator.pop(d, ctl.text), child: const Text('Save'))],
                          ));
                      if (t != null && t.trim().isNotEmpty) { ch.title = t.trim(); set(() {}); setState(() {}); _save(); }
                    } else if (v == 'delete') {
                      final ok = await showDialog<bool>(context: c, builder: (d) => AlertDialog(
                            title: const Text('Delete this chat?'), content: Text('"${ch.title}" will be removed from this phone.'),
                            actions: [TextButton(onPressed: () => Navigator.pop(d), child: const Text('Cancel')), FilledButton(style: FilledButton.styleFrom(backgroundColor: bad), onPressed: () => Navigator.pop(d, true), child: const Text('Delete'))],
                          ));
                      if (ok == true) { chats.remove(ch); if (chat == ch) chat = null; set(() {}); setState(() {}); _save(); }
                    }
                  },
                  itemBuilder: (_) => const [PopupMenuItem(value: 'rename', child: Text('Rename')), PopupMenuItem(value: 'delete', child: Text('Delete'))],
                ),
              ),
            ],
          ]),
        );
      }),
    );
  }

  @override
  Widget build(BuildContext context) {
    final msgs = chat?.messages ?? [];
    final off = status != null && status!['enabled'] == false;
    return Scaffold(
      appBar: AppBar(
        automaticallyImplyLeading: !widget.root,
        title: const Row(children: [Icon(Icons.auto_awesome_rounded, color: Color(0xFFA855F7)), SizedBox(width: 8), Text('Ask AI')]),
        actions: [
          IconButton(tooltip: 'Chats', icon: const Icon(Icons.history_rounded), onPressed: _history),
          IconButton(tooltip: 'New chat', icon: const Icon(Icons.add_comment_outlined), onPressed: _newChat),
        ],
      ),
      body: Column(children: [
        Expanded(
          child: off
              ? EmptyView(
                  title: status!['switchedOff'] == true ? 'Ask AI is switched off' : 'AI is not available',
                  message: status!['error']?.toString() ?? (status!['switchedOff'] == true ? 'An administrator turned it off in System settings.' : 'The server has no AI key configured.'),
                  icon: Icons.power_settings_new_rounded)
              : msgs.isEmpty
                  ? _welcome()
                  : ListView.builder(
                      controller: scroll,
                      padding: const EdgeInsets.fromLTRB(14, 8, 14, 16),
                      itemCount: msgs.length + (busy ? 1 : 0),
                      itemBuilder: (c, i) => i == msgs.length ? const _Typing() : _bubble(i, msgs[i]),
                    ),
        ),
        if (!off) _composer(),
      ]),
    );
  }

  Widget _welcome() => ListView(padding: const EdgeInsets.all(20), children: [
        const SizedBox(height: 20),
        Center(
          child: Container(
            width: 76, height: 76,
            decoration: const BoxDecoration(shape: BoxShape.circle, gradient: LinearGradient(colors: [Color(0xFFA855F7), Color(0xFF6366F1)])),
            child: const Icon(Icons.auto_awesome_rounded, color: Colors.white, size: 38),
          ),
        ),
        const SizedBox(height: 14),
        const Text('Ask about your plant data', textAlign: TextAlign.center, style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
        const SizedBox(height: 4),
        Text('Answers use only the data you are allowed to see, with the figures checked against the database.', textAlign: TextAlign.center, style: TextStyle(color: context.cs.onSurfaceVariant)),
        const SizedBox(height: 20),
        for (final s in suggestions.take(6))
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Card(
              child: ListTile(
                leading: const Icon(Icons.chat_bubble_outline_rounded, size: 20),
                title: Text(s, style: const TextStyle(fontSize: 14)),
                trailing: const Icon(Icons.north_east_rounded, size: 18),
                onTap: () => _ask(s),
              ),
            ),
          ),
      ]);

  Widget _bubble(int i, _Msg m) {
    final user = m.role == 'user';
    final err = m.role == 'error';
    final cs = context.cs;
    final bubble = Container(
      constraints: BoxConstraints(maxWidth: MediaQuery.of(context).size.width * (user ? 0.8 : 0.92)),
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
      decoration: BoxDecoration(
        gradient: user ? LinearGradient(colors: [cs.primary, Color.lerp(cs.primary, const Color(0xFFA855F7), 0.35)!]) : null,
        color: user ? null : err ? bad.withValues(alpha: 0.1) : cs.surfaceContainer,
        borderRadius: BorderRadius.only(
          topLeft: const Radius.circular(18), topRight: const Radius.circular(18),
          bottomLeft: Radius.circular(user ? 18 : 4), bottomRight: Radius.circular(user ? 4 : 18),
        ),
      ),
      child: user
          ? Text(m.content, style: TextStyle(color: cs.onPrimary, fontSize: 14.5))
          : err
              ? Row(mainAxisSize: MainAxisSize.min, children: [const Icon(Icons.error_outline, color: bad, size: 18), const SizedBox(width: 6), Flexible(child: Text(m.content))])
              : GptMarkdown(m.content, style: TextStyle(fontSize: 14.5, color: cs.onSurface, height: 1.4)),
    );
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 5),
      child: Column(crossAxisAlignment: user ? CrossAxisAlignment.end : CrossAxisAlignment.start, children: [
        GestureDetector(onLongPress: () => _actions(i), child: bubble),
        if (!user && m.sources.isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(top: 4),
            child: Wrap(spacing: 4, runSpacing: 4, children: [for (final s in m.sources.take(6)) Pill(s is Map ? '${s['label'] ?? s['title'] ?? s['name'] ?? 'Source'}' : '$s', color: info)]),
          ),
        Padding(
          padding: const EdgeInsets.only(top: 2),
          child: Row(mainAxisSize: MainAxisSize.min, children: [
            Text(DateTimeFormat.hm(m.at), style: TextStyle(fontSize: 10.5, color: cs.onSurfaceVariant)),
            _mini(Icons.copy_rounded, () => _copy(m.content)),
            if (user) _mini(Icons.edit_outlined, () => _edit(i)),
            if (!user) _mini(Icons.autorenew_rounded, () => _regenerate(i)),
            _mini(Icons.more_horiz_rounded, () => _actions(i)),
          ]),
        ),
      ]),
    );
  }

  Widget _mini(IconData icon, VoidCallback onTap) => InkWell(
        borderRadius: BorderRadius.circular(20), onTap: onTap,
        child: Padding(padding: const EdgeInsets.all(6), child: Icon(icon, size: 15, color: context.cs.onSurfaceVariant)),
      );

  Widget _composer() => SafeArea(
        top: false,
        child: Container(
          padding: const EdgeInsets.fromLTRB(12, 8, 12, 10),
          decoration: BoxDecoration(color: context.cs.surface, border: Border(top: BorderSide(color: context.cs.outlineVariant.withValues(alpha: 0.4)))),
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            if (editing != null)
              Row(children: [
                const Icon(Icons.edit_rounded, size: 16, color: info),
                const SizedBox(width: 6),
                const Expanded(child: Text('Editing your question — answers after it will be replaced', style: TextStyle(fontSize: 12, color: info))),
                TextButton(onPressed: () { setState(() => editing = null); input.clear(); }, child: const Text('Cancel')),
              ]),
            Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
              Expanded(
                child: TextField(
                  controller: input, focusNode: focus, minLines: 1, maxLines: 5,
                  textInputAction: TextInputAction.newline,
                  decoration: InputDecoration(hintText: 'Ask about production, rejections, stock…', border: OutlineInputBorder(borderRadius: BorderRadius.circular(24)), contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12)),
                ),
              ),
              const SizedBox(width: 8),
              AnimatedSwitcher(
                duration: const Duration(milliseconds: 200),
                child: busy
                    ? IconButton.filled(key: const ValueKey('stop'), style: IconButton.styleFrom(backgroundColor: bad), onPressed: _stop, icon: const Icon(Icons.stop_rounded))
                    : IconButton.filled(key: const ValueKey('send'), onPressed: () => editing != null ? _saveEdit() : _ask(input.text), icon: Icon(editing != null ? Icons.check_rounded : Icons.arrow_upward_rounded)),
              ),
            ]),
          ]),
        ),
      );
}

class DateTimeFormat {
  static String hm(DateTime d) => '${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';
}

class _Typing extends StatefulWidget {
  const _Typing();
  @override
  State<_Typing> createState() => _TypingState();
}

class _TypingState extends State<_Typing> with SingleTickerProviderStateMixin {
  late final c = AnimationController(vsync: this, duration: const Duration(milliseconds: 900))..repeat();
  @override
  void dispose() { c.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) => Align(
        alignment: Alignment.centerLeft,
        child: Container(
          margin: const EdgeInsets.symmetric(vertical: 6),
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
          decoration: BoxDecoration(color: context.cs.surfaceContainer, borderRadius: BorderRadius.circular(18)),
          child: AnimatedBuilder(
            animation: c,
            builder: (_, _) => Row(mainAxisSize: MainAxisSize.min, children: [
              for (var i = 0; i < 3; i++)
                Container(
                  margin: const EdgeInsets.symmetric(horizontal: 2.5),
                  width: 8, height: 8,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    color: context.cs.primary.withValues(alpha: 0.3 + 0.7 * (((c.value * 3 - i) % 3) < 1 ? 1 - ((c.value * 3 - i) % 3) : 0)),
                  ),
                ),
              const SizedBox(width: 8),
              Text('Checking the data…', style: TextStyle(fontSize: 12.5, color: context.cs.onSurfaceVariant)),
            ]),
          ),
        ),
      );
}
