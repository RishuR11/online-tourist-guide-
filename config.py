import os
from dotenv import load_dotenv

# Load environment variables from .env file
load_dotenv()

class Config:
    """Base config."""
    SECRET_KEY = os.getenv('SECRET_KEY', 'smart-tourist-guide-super-secret-key-2026')
    DATABASE_PATH = os.path.join(os.path.abspath(os.path.dirname(__file__)), 'database', 'tourist.db')
    LOCATIONIQ_API_KEY = os.getenv('LOCATIONIQ_API_KEY', 'pk.9dfe8dc7380df63cad04ee22c13f462d')
    GEMINI_API_KEY = os.getenv('GEMINI_API_KEY', '')
    OPENROUTER_API_KEY = os.getenv('OPENROUTER_API_KEY', '')
    SESSION_COOKIE_NAME = 'smart_tourist_session'