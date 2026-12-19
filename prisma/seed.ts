// Must come first: the payment-details helper carries `import 'server-only'`, which throws in plain Node.
import '../scripts/server-only-stub';

import { PrismaClient } from '.prisma/non-market-client';
import { PrismaPg } from '@prisma/adapter-pg';
import bcrypt from 'bcryptjs';

import { paymentDetailsForWrite } from '../lib/affiliate/payment-details-crypto';

const adapter = new PrismaPg({
  connectionString: process.env['DATABASE_URL'],
  ssl: { rejectUnauthorized: false },
});
const prisma = new PrismaClient({ adapter });

/**
 * Database Seed Script for Trading Alerts SaaS
 *
 * Creates initial admin user for development and production setup
 * Uses environment variables for configuration
 * Follows security best practices with bcrypt hashing
 *
 * Schema: 63-column MarketData flat schema (v4.0 — EA v2.27+)
 * MarketData columns: 9 system + 16 FREE + 38 PRO = 63 total
 */

async function main() {
  console.log('🌱 Starting database seed...');

  // Get admin credentials from environment variables
  const adminEmail = process.env['ADMIN_EMAIL'] || 'admin@tradingalerts.com';
  const adminPassword = process.env['ADMIN_PASSWORD'] || 'ChangeMe123!';
  const adminName = process.env['ADMIN_NAME'] || 'Admin User';

  // Validate environment variables
  if (!adminEmail || !adminPassword) {
    throw new Error(
      'ADMIN_EMAIL and ADMIN_PASSWORD environment variables are required'
    );
  }

  // Hash password using bcrypt with 10 rounds (industry standard)
  const hashedPassword = await bcrypt.hash(adminPassword, 10);

  try {
    // Create or upsert admin user
    const admin = await prisma.user.upsert({
      where: { email: adminEmail },
      update: {
        name: adminName,
        password: hashedPassword,
        tier: 'PRO', // Admin gets PRO tier
        role: 'ADMIN',
        emailVerified: new Date(), // Admin email is pre-verified
        isActive: true,
        hasUsedStripeTrial: false,
        hasUsedThreeDayPlan: false,
      },
      create: {
        email: adminEmail,
        name: adminName,
        password: hashedPassword,
        tier: 'PRO', // Admin gets PRO tier
        role: 'ADMIN',
        emailVerified: new Date(), // Admin email is pre-verified
        isActive: true,
        hasUsedStripeTrial: false,
        hasUsedThreeDayPlan: false,
      },
      select: {
        id: true,
        email: true,
        name: true,
        tier: true,
        role: true,
        createdAt: true,
      },
    });

    console.log('✅ Admin user created successfully:');
    console.log(`   Email: ${admin.email}`);
    console.log(`   Name: ${admin.name}`);
    console.log(`   Tier: ${admin.tier}`);
    console.log(`   Role: ${admin.role}`);
    console.log(`   Created: ${admin.createdAt.toISOString()}`);

    // Create E2E test users & Fixed Accounts across all environments
    const testUsers = [
      {
        email: 'free-test@trading-alerts.test',
        password: 'TestPassword123!',
        name: 'Free Test User',
        tier: 'FREE' as const,
        role: 'USER' as const,
      },
      {
        email: 'pro-test@trading-alerts.test',
        password: 'TestPassword123!',
        name: 'Pro Test User',
        tier: 'PRO' as const,
        role: 'USER' as const,
      },
      {
        email: 'admin-test@trading-alerts.test',
        password: 'AdminPassword123!',
        name: 'Admin Test User',
        tier: 'PRO' as const,
        role: 'ADMIN' as const,
      },
      {
        email: 'affiliate-test@trading-alerts.test',
        password: 'AffiliatePassword123!',
        name: 'Affiliate Test User',
        tier: 'FREE' as const,
        role: 'USER' as const,
        isAffiliate: true,
      },
      {
        email: 'affiliate-pro-test@trading-alerts.test',
        password: 'AffiliatePassword123!',
        name: 'Affiliate Pro Test User',
        tier: 'PRO' as const,
        role: 'USER' as const,
        isAffiliate: true,
      },
      {
        email: 'unverified@trading-alerts.test',
        password: 'TestPassword123!',
        name: 'Unverified Test User',
        tier: 'FREE' as const,
        role: 'USER' as const,
        emailVerified: false,
      },
    ];

    for (const testUser of testUsers) {
      const hashedTestPassword = await bcrypt.hash(testUser.password, 10);
      const createdUser = await prisma.user.upsert({
        where: { email: testUser.email },
        update: {
          name: testUser.name,
          password: hashedTestPassword,
          tier: testUser.tier,
          role: testUser.role,
          isAffiliate: ('isAffiliate' in testUser
            ? testUser.isAffiliate
            : false) as boolean,
          emailVerified: testUser.emailVerified === false ? null : new Date(),
          isActive: true,
        },
        create: {
          email: testUser.email,
          name: testUser.name,
          password: hashedTestPassword,
          tier: testUser.tier,
          role: testUser.role,
          isAffiliate: ('isAffiliate' in testUser
            ? testUser.isAffiliate
            : false) as boolean,
          emailVerified: testUser.emailVerified === false ? null : new Date(),
          isActive: true,
          hasUsedStripeTrial: false,
          hasUsedThreeDayPlan: false,
        },
      });

      if (
        testUser.email === 'affiliate-test@trading-alerts.test' ||
        testUser.email === 'affiliate-pro-test@trading-alerts.test'
      ) {
        await prisma.affiliateProfile.upsert({
          where: { userId: createdUser.id },
          update: {
            fullName: testUser.name,
            country: 'US',
            status: 'ACTIVE',
          },
          create: {
            userId: createdUser.id,
            fullName: testUser.name,
            country: 'US',
            status: 'ACTIVE',
            paymentMethod: 'WISE',
            ...paymentDetailsForWrite({}),
          },
        });
      }
    }

    console.log('✅ E2E test users created:');
    console.log('   - free-test@trading-alerts.test (FREE)');
    console.log('   - pro-test@trading-alerts.test (PRO)');
    console.log('   - admin-test@trading-alerts.test (ADMIN)');
    console.log('   - affiliate-test@trading-alerts.test (AFFILIATE / FREE)');
    console.log(
      '   - affiliate-pro-test@trading-alerts.test (AFFILIATE / PRO)'
    );
    console.log('   - unverified@trading-alerts.test (UNVERIFIED)');

    // V8: watchlists removed from the product — no watchlist seeding.

    // Create sample alerts for demonstration (XAUUSD M5/M15 only)
    const sampleAlerts = [
      {
        symbol: 'XAUUSD',
        timeframe: 'M5',
        condition: JSON.stringify({
          type: 'price_touch_line',
          line: 'horizontal',
          direction: 'resistance',
          description: 'Price approaches XAUUSD M5 horizontal resistance',
        }),
        alertType: 'PRICE_TOUCH_LINE',
        name: 'XAUUSD M5 Resistance Alert',
      },
      {
        symbol: 'XAUUSD',
        timeframe: 'M15',
        condition: JSON.stringify({
          type: 'fractal_signal',
          fractal: 'diagonal',
          direction: 'support',
          description: 'XAUUSD M15 diagonal support line touch',
        }),
        alertType: 'FRACTAL_NEW',
        name: 'XAUUSD M15 Support Alert',
      },
    ];

    for (const alert of sampleAlerts) {
      await prisma.alert.create({
        data: {
          userId: admin.id,
          symbol: alert.symbol,
          timeframe: alert.timeframe,
          condition: alert.condition,
          alertType: alert.alertType,
          name: alert.name,
          isActive: true,
        },
      });
    }

    console.log('✅ Sample alerts created (2 demonstration alerts)');

    // Create SystemConfig entries for affiliate settings
    const systemConfigEntries = [
      {
        key: 'affiliate_discount_percent',
        value: '20.0',
        valueType: 'number',
        description: 'Discount percentage for customers using affiliate codes',
        category: 'affiliate',
      },
      {
        key: 'affiliate_commission_percent',
        value: '20.0',
        valueType: 'number',
        description: 'Commission percentage for affiliates on net revenue',
        category: 'affiliate',
      },
      {
        key: 'affiliate_codes_per_month',
        value: '15',
        valueType: 'number',
        description: 'Number of codes distributed to each affiliate monthly',
        category: 'affiliate',
      },
      {
        key: 'affiliate_base_price',
        value: '29.0',
        valueType: 'number',
        description: 'Base subscription price in USD before discount',
        category: 'affiliate',
      },
      {
        key: 'affiliate_three_day_price',
        value: '1.99',
        valueType: 'number',
        description: '3-day trial plan price in USD (dLocal only)',
        category: 'affiliate',
      },
      // Disbursement payout settings (DECISION-LOG F83) — defaults equal
      // pre-F83 behaviour; `update: {}` below never overwrites a real value.
      {
        key: 'disbursement_enabled',
        value: 'true',
        valueType: 'boolean',
        description:
          'Master switch for automated and manual affiliate payouts (env DISBURSEMENT_ENABLED=false overrides)',
        category: 'disbursement',
      },
      {
        key: 'disbursement_minimum_payout_usd',
        value: '50',
        valueType: 'number',
        description:
          'Minimum approved commission balance (USD) before a payout',
        category: 'disbursement',
      },
      {
        key: 'disbursement_max_batch_size',
        value: '100',
        valueType: 'number',
        description: 'Maximum payments per disbursement batch',
        category: 'disbursement',
      },
      {
        key: 'affiliate_commission_approval_days',
        value: '14',
        valueType: 'number',
        description:
          'Days after a commission is earned before it is auto-approved (refund window)',
        category: 'disbursement',
      },
      // Reseller program (Milestone 1) — DEV/CI CONVENIENCE ONLY. The four money
      // keys (wholesale, retail, view-bonus rate and cap) are deliberately NOT
      // seeded: they have no default and the admin sets them in
      // /admin/settings/reseller. `update: {}` below never overwrites a real value.
      {
        key: 'reseller_program_enabled',
        value: 'false',
        valueType: 'boolean',
        description:
          'Master switch for code redemption and new reseller contract/batch issuance (env RESELLER_PROGRAM_ENABLED=false overrides). Expiry crons ignore it.',
        category: 'reseller',
      },
      {
        key: 'reseller_code_duration_days',
        value: '30',
        valueType: 'number',
        description: 'PRO days granted per code (fixed at 30 in the MVP).',
        category: 'reseller',
      },
      {
        key: 'reseller_default_batch_size',
        value: '10',
        valueType: 'number',
        description: 'Default number of PENDING_PAYMENT codes per batch.',
        category: 'reseller',
      },
      {
        key: 'reseller_max_unpaid_codes',
        value: '10',
        valueType: 'number',
        description:
          'Maximum concurrent PENDING_PAYMENT codes per reseller (at least the default batch size).',
        category: 'reseller',
      },
      {
        key: 'reseller_pending_code_ttl_days',
        value: '90',
        valueType: 'number',
        description:
          'Days after which an unfunded PENDING_PAYMENT code is reclaimed. Funded ACTIVE codes never expire automatically.',
        category: 'reseller',
      },
      {
        key: 'reseller_remittance_sla_hours',
        value: '48',
        valueType: 'number',
        description:
          'Hours from the reseller reporting a sale to a confirmed wholesale settlement.',
        category: 'reseller',
      },
      {
        key: 'reseller_view_bonus_window_days',
        value: '30',
        valueType: 'number',
        description:
          'Days after publication before a Day-30 View Bonus claim is eligible (fixed at 30 in the MVP).',
        category: 'reseller',
      },
      {
        key: 'reseller_view_bonus_min_geo_share_pct',
        value: '50.01',
        valueType: 'number',
        description:
          'Minimum share (%) of viewers in the eligible countries for a View Bonus (Agreement 5.3 "majority").',
        category: 'reseller',
      },
      {
        key: 'reseller_eligible_countries',
        value: '["TH","MY","VN","ID","BR"]',
        valueType: 'json',
        description:
          'Eligible target jurisdictions (ISO-3166-1 alpha-2) for View Bonus geo verification.',
        category: 'reseller',
      },
    ];

    for (const config of systemConfigEntries) {
      await prisma.systemConfig.upsert({
        where: { key: config.key },
        update: {},
        create: config,
      });
    }

    console.log(
      '✅ SystemConfig entries created (affiliate + disbursement + reseller settings)'
    );

    // Seed the affiliate Media Kit with the real brand asset files copied
    // into public/ (davintrade-ai-icon.png, DavinTrade_Logo.jpg,
    // marketing-icon.svg) plus one swipe-copy text asset, so the media-kit
    // pages have real content on a fresh database. Keyed by a stable id so
    // reseeding is idempotent.
    const marketingAssets = [
      {
        id: 'seed-marketing-asset-mascot-icon',
        title: 'Davin AI App Icon (Transparent 512x512)',
        category: 'MASCOTS' as const,
        format: 'PNG',
        resolution: '512x512',
        fileUrl: '/davintrade-ai-icon.png',
        fileSize: 400519,
      },
      {
        id: 'seed-marketing-asset-brand-logo',
        title: 'DavinTrade Official Horizontal Banner Logo',
        category: 'BRAND_LOGOS' as const,
        format: 'JPG',
        resolution: '1200x400',
        fileUrl: '/DavinTrade_Logo.jpg',
        fileSize: 77251,
      },
      {
        id: 'seed-marketing-asset-vector-icon',
        title: 'Scalable Vector SVG Brand Pack',
        category: 'BRAND_LOGOS' as const,
        format: 'SVG',
        resolution: 'Vector',
        fileUrl: '/marketing-icon.svg',
        fileSize: 1329,
      },
    ];

    for (const asset of marketingAssets) {
      await prisma.marketingAsset.upsert({
        where: { id: asset.id },
        update: {},
        create: { ...asset, status: 'ACTIVE' },
      });
    }

    await prisma.marketingAsset.upsert({
      where: { id: 'seed-marketing-asset-swipe-copy' },
      update: {},
      create: {
        id: 'seed-marketing-asset-swipe-copy',
        title: 'Telegram & Discord High-Converting Alert Swipe',
        category: 'SWIPE_COPY',
        format: 'TXT',
        resolution: 'Text Copy',
        copyText:
          '⚡ Just tested DavinTrade AI for Gold (XAUUSD) M5/M15 fractal setups. Sub-millisecond tick detection and the AI copilot gives instant support/resistance analysis. Use my referral link for an exclusive discount.',
        status: 'ACTIVE',
      },
    });

    console.log('✅ Marketing Resources / Media Kit assets seeded (4 assets)');
    console.log('');
    console.log('🎉 Database seeding completed successfully!');
    console.log('');
    console.log('📋 Summary:');
    console.log(`   Admin User: ${admin.email} (${admin.role}, ${admin.tier})`);
    console.log(`   Sample Alerts: 2 demonstration alerts`);
    console.log('');
    console.log('🔐 Login Credentials:');
    console.log(`   Email: ${adminEmail}`);
    console.log(`   Password: ${adminPassword}`);
    console.log('');
    console.log('⚠️  IMPORTANT: Change these credentials in production!');
  } catch (error) {
    console.error('❌ Database seeding failed:', error);
    throw error;
  }
}

// Run seed function with proper error handling
main()
  .catch((e) => {
    console.error('Seed script error:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
