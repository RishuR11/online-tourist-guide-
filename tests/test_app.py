import unittest
import json
from app import app

class TestTouristGuide(unittest.TestCase):
    
    def setUp(self):
        self.app = app.test_client()
        self.app.testing = True
    
    def test_home_page(self):
        response = self.app.get('/')
        self.assertEqual(response.status_code, 200)
    
    def test_api_search(self):
        # Test with mock data
        response = self.app.post('/api/search', 
            data=json.dumps({'query': 'test'}),
            content_type='application/json')
        self.assertEqual(response.status_code, 401)  # Unauthorized
    
    def test_login_page(self):
        response = self.app.get('/login')
        self.assertEqual(response.status_code, 200)

if __name__ == '__main__':
    unittest.main()