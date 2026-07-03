import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:forge_app/create/project_store.dart';
import 'package:forge_app/model/project.dart';
import 'package:forge_app/net/forge_client.dart';

void main() {
  late Directory tempDir;
  setUp(() async => tempDir = await Directory.systemTemp.createTemp('forge_projects_test_'));
  tearDown(() async {
    if (tempDir.existsSync()) await tempDir.delete(recursive: true);
  });

  final at = DateTime.parse('2026-07-03T10:00:00.000');

  Project sampleProject() => Project(
        id: 'p1',
        title: 'Water Tracker',
        messages: const [ChatMessage.user('a water tracker'), ChatMessage.assistant('How many glasses?')],
        status: ProjectStatus.cooking,
        createdAt: at,
        updatedAt: at,
        appId: 'water-tracker',
        jobId: 'job-1',
        stage: 'generating',
      );

  group('Project JSON', () {
    test('round-trips, preserving the transcript and lifecycle', () {
      final restored = Project.fromJson(sampleProject().toJson());
      expect(restored.id, 'p1');
      expect(restored.title, 'Water Tracker');
      expect(restored.messages.map((m) => m.content), ['a water tracker', 'How many glasses?']);
      expect(restored.messages.first.role, 'user');
      expect(restored.status, ProjectStatus.cooking);
      expect(restored.appId, 'water-tracker');
      expect(restored.jobId, 'job-1');
      expect(restored.stage, 'generating');
    });

    test('a fresh draft starts empty', () {
      final draft = Project.draft(id: 'p2', now: at);
      expect(draft.status, ProjectStatus.draft);
      expect(draft.messages, isEmpty);
      expect(draft.appId, isNull);
    });
  });

  group('ProjectStore', () {
    test('saves and lists a project (the chat survives)', () async {
      final store = ProjectStore.at(tempDir);
      await store.save(sampleProject());

      final listed = await store.list();
      expect(listed, hasLength(1));
      expect(listed.single.messages, hasLength(2));
    });

    test('lists most-recently-updated first', () async {
      final store = ProjectStore.at(tempDir);
      await store.save(sampleProject().copyWith(updatedAt: at));
      await store.save(Project.draft(id: 'p2', now: at.add(const Duration(minutes: 5))));

      final listed = await store.list();
      expect(listed.map((p) => p.id), ['p2', 'p1']);
    });

    test('remove deletes the project', () async {
      final store = ProjectStore.at(tempDir);
      await store.save(sampleProject());
      await store.remove('p1');
      expect(await store.list(), isEmpty);
    });

    test('newId is unique across calls', () {
      final store = ProjectStore.at(tempDir);
      expect(store.newId(), isNot(store.newId()));
    });
  });
}
