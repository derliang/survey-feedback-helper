"""ci-runner.py 的單元測試（#352）：python3 -m unittest discover -s .ci -p 'test_*.py'"""
import importlib.util
import os
import unittest

_spec = importlib.util.spec_from_file_location('ci_runner', os.path.join(os.path.dirname(__file__), 'ci-runner.py'))
ci = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(ci)

TREE = 't' * 40
HEAD = 'a' * 40


class CacheDecisionTest(unittest.TestCase):
    def test_clean_head_uses_cache(self):
        key, why = ci.cache_decision(HEAD, HEAD, '', TREE, ['npm test'], 'cfg', ['lock', 'v24'])
        self.assertIsNotNone(key)
        self.assertIsNone(why)

    def test_dirty_worktree_skips_cache(self):
        key, why = ci.cache_decision(HEAD, HEAD, ' M src/a.ts', TREE, ['npm test'], 'cfg', [])
        self.assertIsNone(key)
        self.assertIn('未提交修改', why)

    def test_pushing_other_commit_skips_cache(self):
        key, why = ci.cache_decision('b' * 40, HEAD, '', TREE, ['npm test'], 'cfg', [])
        self.assertIsNone(key)
        self.assertIn('不是目前的 HEAD', why)

    def test_key_includes_environment(self):
        k1, _ = ci.cache_decision(HEAD, HEAD, '', TREE, ['npm test'], 'cfg', ['lock1', 'v24.1.0'])
        k2, _ = ci.cache_decision(HEAD, HEAD, '', TREE, ['npm test'], 'cfg', ['lock2', 'v24.1.0'])
        k3, _ = ci.cache_decision(HEAD, HEAD, '', TREE, ['npm test'], 'cfg', ['lock1', 'v22.0.0'])
        self.assertEqual(len({k1, k2, k3}), 3)

    def test_no_lsha_uses_head(self):
        key, _ = ci.cache_decision(None, HEAD, '', TREE, ['npm test'], 'cfg', [])
        self.assertIsNotNone(key)


if __name__ == '__main__':
    unittest.main()
