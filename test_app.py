import unittest
import app

class Tests(unittest.TestCase):
    def test_demo(self):
        self.assertEqual(len(app.demo['links']),5)
        self.assertIn(['tests/auth.test.ts','src/auth.ts',1],app.demo['links'])
    def test_python(self):
        d=app.graph('sample',{'pkg/a.py':'from . import b','pkg/b.py':'import pkg.a','icon.png':None})
        self.assertEqual(len(d['links']),2)
        self.assertIn(('pkg',True),d['nodes'])
        self.assertIn(('icon.png',False),d['nodes'])
    def test_url(self):
        with self.assertRaises(ValueError): app.download('https://github.com.example.org/user/project')
