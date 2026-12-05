import unittest

from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from backend.app.models import Base, Tenant, User


class TestTenantUserRelationships(unittest.TestCase):
    def setUp(self) -> None:
        self.engine = create_engine("sqlite://", poolclass=StaticPool)
        Base.metadata.create_all(self.engine)

    def tearDown(self) -> None:
        self.engine.dispose()

    def test_tenant_and_user_relationships_persist(self) -> None:
        with Session(self.engine) as db:
            tenant = Tenant(name="Test Company")
            db.add(tenant)
            db.flush()

            user1 = User(
                tenant_id=tenant.id,
                name="Ameya",
                email="ameya@test.com",
                password_hash="test_hash",
            )
            user2 = User(
                tenant_id=tenant.id,
                name="Rahul",
                email="rahul@test.com",
                password_hash="test_hash",
            )
            db.add_all([user1, user2])
            db.commit()
            db.expire_all()

            self.assertCountEqual(
                [user.name for user in tenant.users],
                ["Ameya", "Rahul"],
            )
            self.assertEqual(user1.tenant.name, "Test Company")