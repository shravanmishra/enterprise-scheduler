"""
Seed 100 finance-domain jobs with up to 5 levels of parent-child hierarchy.
Truncates job_definitions, job_dependencies, daily_job_runs, then inserts fresh data.
"""
import json
import os
import sqlite3
import sys

DB = os.path.join(os.path.dirname(__file__), "orchestrator.db")

# ──────────────────────────────────────────────────────────────────────────────
# Job definitions
# Each entry: (name_suffix, job_type, queue, payload, parent_indices, schedule_time)
# parent_indices = list of 0-based indices into JOBS for parents
# schedule_time  = "HH:MM" string or None
# ──────────────────────────────────────────────────────────────────────────────
JOBS = [
    # ═══ LEVEL 1: Root jobs (no parents) ═════════════════════════════════════
    #  0
    ("BUSINESS_DATE_INITIALIZATION",       "SHELL",      "infra-core-queue",
     {"cmd": "python3 set_business_date.py --date {run_date}"},
     [], "06:00"),
    #  1
    ("EOD_MARKET_DATA_RECEIPT",            "FILEWATCHER", "network-io-queue",
     {"watch_path": "/data/market/eod/", "extensions": [".csv", ".xml"], "timeout_sec": 7200},
     [], "16:00"),
    #  2
    ("TRADE_CAPTURE_BLOTTER_CLOSE",        "EXE",        "win-legacy-queue",
     {"executable": "C:\\Bloomberg\\TOMS\\close_blotter.exe", "args": "--date {run_date}"},
     [], "16:30"),
    #  3
    ("END_OF_DAY_POSITIONS_SNAPSHOT",      "STOREDPROC", "db-workers-queue",
     {"proc": "sp_SnapshotEODPositions", "params": {"run_date": "{run_date}", "scope": "ALL_FUNDS"}},
     [], "16:45"),
    #  4
    ("RISK_MONITORING_THRESHOLDS_REVIEW",  "SQL",        "db-workers-queue",
     {"sql": "EXEC sp_ReviewRiskThresholds @RunDate = '{run_date}'"},
     [], "07:00"),
    #  5
    ("REGULATORY_FILING_CALENDAR_CHECK",   "SQL",        "db-workers-queue",
     {"sql": "EXEC sp_CheckRegulatoryDeadlines @RunDate = '{run_date}'"},
     [], "06:30"),
    #  6
    ("SYSTEM_INFRASTRUCTURE_HEALTH_PROBE", "SHELL",      "infra-core-queue",
     {"cmd": "python3 health_probe.py --targets db,feeds,api --date {run_date}"},
     [], "05:50"),
    #  7
    ("AUDIT_TRAIL_LOG_ROTATION",           "SHELL",      "infra-core-queue",
     {"cmd": "python3 rotate_logs.py --retain-days 90 --compress"},
     [], "05:45"),
    #  8
    ("CLIENT_STATIC_DATA_SYNCHRONIZATION", "EXE",        "win-legacy-queue",
     {"executable": "ClientDataSync.exe", "source": "CRM", "target": "RISK_DB"},
     [], "06:15"),
    #  9
    ("BENCHMARK_INDEX_DATA_LOAD",          "EXE",        "network-io-queue",
     {"executable": "MSCIDataLoader.exe", "indices": ["SPX", "MXUS", "MXEU", "MXJP", "MXEM"], "date": "{run_date}"},
     [], "16:05"),

    # ═══ LEVEL 2 ═════════════════════════════════════════════════════════════
    # 10 — child of 0
    ("BUSINESS_DATE_BROADCAST",            "SHELL",      "infra-core-queue",
     {"cmd": "python3 broadcast_date.py --date {run_date} --targets all_systems"},
     [0], None),
    # 11 — child of 0
    ("HOLIDAY_CALENDAR_VERIFICATION",      "SQL",        "db-workers-queue",
     {"sql": "EXEC sp_VerifyHolidayCalendar @RunDate = '{run_date}', @Markets = 'US,UK,EU,JP'"},
     [0], None),
    # 12 — child of 0
    ("T_PLUS_SETTLEMENT_DATES_CALCULATION","SQL",        "db-workers-queue",
     {"sql": "EXEC sp_CalcSettlementDates @TradeDate = '{run_date}', @Calendars = 'USNY,GBLO,EUTA'"},
     [0], None),
    # 13 — child of 1
    ("EQUITY_EOD_PRICE_PULL",              "EXE",        "win-legacy-queue",
     {"executable": "BloombergBDH.exe", "fields": ["PX_LAST", "PX_VOLUME", "VWAP"], "universe": "PORTFOLIO_UNIVERSE"},
     [1], None),
    # 14 — child of 1
    ("FX_CLOSING_RATES_PULL",              "EXE",        "network-io-queue",
     {"executable": "ReutersEikon.exe", "rics": ["EUR=", "GBP=", "JPY=", "AUD=", "CHF=", "CAD="]},
     [1], None),
    # 15 — child of 1
    ("GOVERNMENT_BOND_YIELD_PULL",         "EXE",        "network-io-queue",
     {"executable": "BloombergBDH.exe", "fields": ["YLD_YTM_MID"], "universe": "GOVT_BOND_UNIVERSE"},
     [1], None),
    # 16 — child of 1
    ("CORPORATE_BOND_SPREAD_PULL",         "EXE",        "network-io-queue",
     {"executable": "ICEDataServices.exe", "feed": "ICERB", "spread_type": "OAS"},
     [1], None),
    # 17 — child of 1
    ("COMMODITY_PRICE_PULL",               "EXE",        "win-legacy-queue",
     {"executable": "CMEDataFeed.exe", "commodities": ["CL1", "GC1", "SI1", "NG1", "ZC1"]},
     [1], None),
    # 18 — child of 2
    ("BLOTTER_TRADE_VALIDATION",           "STOREDPROC", "db-workers-queue",
     {"proc": "sp_ValidateBlotterTrades", "params": {"run_date": "{run_date}", "reject_threshold": 0}},
     [2], None),
    # 19 — child of 2
    ("TRADE_STATIC_ENRICHMENT",            "STOREDPROC", "db-workers-queue",
     {"proc": "sp_EnrichTradeStatic", "params": {"run_date": "{run_date}", "fields": ["CUSIP", "ISIN", "SEDOL", "BBG_ID"]}},
     [2], None),
    # 20 — child of 2
    ("TRADE_ALLOCATION_PROCESSING",        "EXE",        "win-legacy-queue",
     {"executable": "AllocationEngine.exe", "method": "PRO_RATA", "date": "{run_date}"},
     [2], None),
    # 21 — child of 3
    ("LONG_SHORT_POSITION_AGGREGATE",      "STOREDPROC", "db-workers-queue",
     {"proc": "sp_AggregateLongShortPositions", "params": {"run_date": "{run_date}", "netting": "GROSS"}},
     [3], None),
    # 22 — child of 3
    ("SECTOR_EXPOSURE_CALCULATION",        "STOREDPROC", "db-workers-queue",
     {"proc": "sp_CalcSectorExposure", "params": {"run_date": "{run_date}", "classification": "GICS"}},
     [3], None),
    # 23 — child of 3
    ("GEOGRAPHIC_EXPOSURE_CALCULATION",    "STOREDPROC", "db-workers-queue",
     {"proc": "sp_CalcGeographicExposure", "params": {"run_date": "{run_date}", "basis": "DOMICILE"}},
     [3], None),
    # 24 — child of 4
    ("INTRADAY_VAR_PRE_ASSESSMENT",        "EXE",        "linux-containers-queue",
     {"executable": "RiskEngine", "mode": "INTRADAY_VAR", "confidence": 0.99, "horizon_days": 1},
     [4], None),
    # 25 — child of 4
    ("CONCENTRATION_LIMIT_LOAD",           "SQL",        "db-workers-queue",
     {"sql": "EXEC sp_LoadConcentrationLimits @RunDate = '{run_date}', @Framework = 'UCITS'"},
     [4], None),
    # 26 — child of 4
    ("STOP_LOSS_BREACH_MONITOR",           "SHELL",      "linux-containers-queue",
     {"cmd": "python3 monitor_stop_loss.py --date {run_date} --alert-channel ops-risk"},
     [4], None),
    # 27 — child of 5
    ("REPORTING_DEADLINE_ALERT",           "SHELL",      "infra-core-queue",
     {"cmd": "python3 deadline_alert.py --date {run_date} --recipients compliance,operations"},
     [5], None),
    # 28 — child of 5
    ("REGULATORY_FILING_QUEUE_BUILD",      "SQL",        "db-workers-queue",
     {"sql": "EXEC sp_BuildRegulatoryFilingQueue @RunDate = '{run_date}'"},
     [5], None),
    # 29 — child of 6
    ("DATABASE_CONNECTION_HEALTH_TEST",    "SHELL",      "infra-core-queue",
     {"cmd": "python3 check_db.py --targets primary,replica,archive"},
     [6], None),
    # 30 — child of 6
    ("MARKET_DATA_FEED_LATENCY_TEST",      "SHELL",      "network-io-queue",
     {"cmd": "python3 check_feed_latency.py --feeds bloomberg,reuters,ice --max-lag-sec 5"},
     [6], None),
    # 31 — child of 6
    ("API_GATEWAY_HEALTH_CHECK",           "SHELL",      "infra-core-queue",
     {"cmd": "python3 health_check.py --url http://api.internal/health --timeout 10"},
     [6], None),
    # 32 — child of 9
    ("INDEX_COMPOSITION_LOAD",             "SQL",        "db-workers-queue",
     {"sql": "EXEC sp_LoadIndexComposition @RunDate = '{run_date}', @Indices = 'SPX,MXUS,MXEU'"},
     [9], None),
    # 33 — child of 9
    ("BENCHMARK_RETURNS_CALCULATION",      "STOREDPROC", "db-workers-queue",
     {"proc": "sp_CalcBenchmarkReturns", "params": {"run_date": "{run_date}", "frequency": "DAILY"}},
     [9], None),
    # 34 — child of 8
    ("CLIENT_ACCOUNT_HIERARCHY_SYNC",      "EXE",        "win-legacy-queue",
     {"executable": "AccountHierarchySync.exe", "source": "ADVENT_APX", "validate": True},
     [8], None),

    # ═══ LEVEL 3 ═════════════════════════════════════════════════════════════
    # 35 — children of 13 + 14
    ("PORTFOLIO_REVALUATION_ENGINE",       "EXE",        "linux-containers-queue",
     {"executable": "PricingEngine", "asset_classes": ["EQUITY", "FX", "BOND", "DERIV"], "valuation": "EOD"},
     [13, 14], None),
    # 36 — child of 13
    ("EQUITY_PRICE_QUALITY_CHECK",         "STOREDPROC", "db-workers-queue",
     {"proc": "sp_QCEquityPrices", "params": {"stale_days": 1, "tolerance_pct": 10, "source_priority": ["BBG", "REUTERS"]}},
     [13], None),
    # 37 — child of 13
    ("CORPORATE_ACTION_PRICE_ADJUSTMENT",  "STOREDPROC", "db-workers-queue",
     {"proc": "sp_AdjustPricesForCorporateActions", "params": {"run_date": "{run_date}", "events": ["SPLIT", "DIVIDEND", "SPINOFF"]}},
     [13], None),
    # 38 — child of 14
    ("FX_RATE_QUALITY_CHECK",              "STOREDPROC", "db-workers-queue",
     {"proc": "sp_QCFXRates", "params": {"max_spread_bps": 50, "check_triangulation": True, "pairs": "ALL"}},
     [14], None),
    # 39 — child of 14
    ("FX_HEDGE_PORTFOLIO_REVALUE",         "STOREDPROC", "db-workers-queue",
     {"proc": "sp_RevalueFXHedges", "params": {"run_date": "{run_date}", "hedge_book": "CENTRAL_FX"}},
     [14], None),
    # 40 — child of 15
    ("YIELD_CURVE_CONSTRUCTION",           "EXE",        "linux-containers-queue",
     {"executable": "YieldCurveBuilder", "curves": ["USD_LIBOR", "EUR_EURIBOR", "GBP_SONIA"], "method": "NELSON_SIEGEL"},
     [15], None),
    # 41 — child of 15
    ("BOND_DURATION_RECALCULATION",        "STOREDPROC", "db-workers-queue",
     {"proc": "sp_RecalcBondDuration", "params": {"run_date": "{run_date}", "analytics": ["DURATION", "CONVEXITY", "DV01"]}},
     [15], None),
    # 42 — child of 16
    ("OPTION_ADJUSTED_SPREAD_CALCULATION", "STOREDPROC", "db-workers-queue",
     {"proc": "sp_CalcOptionAdjustedSpread", "params": {"run_date": "{run_date}", "model": "HULL_WHITE"}},
     [16], None),
    # 43 — child of 16
    ("CREDIT_RISK_SCORE_UPDATE",           "STOREDPROC", "db-workers-queue",
     {"proc": "sp_UpdateCreditRiskScores", "params": {"run_date": "{run_date}", "rating_agencies": ["MOODY", "SP", "FITCH"]}},
     [16], None),
    # 44 — child of 19
    ("PRIME_BROKER_TRADE_CONFIRM",         "EXE",        "network-io-queue",
     {"executable": "FIXConnector.exe", "venue": "PRIME_BROKER", "protocol": "FIX44", "session": "CONFIRM"},
     [19], None),
    # 45 — child of 19
    ("SETTLEMENT_AGENT_ROUTING",           "STOREDPROC", "db-workers-queue",
     {"proc": "sp_RouteToSettlementAgent", "params": {"run_date": "{run_date}", "markets": ["US", "EU", "APAC"]}},
     [19], None),
    # 46 — child of 20
    ("FUND_ALLOCATION_VERIFICATION",       "STOREDPROC", "db-workers-queue",
     {"proc": "sp_VerifyFundAllocations", "params": {"run_date": "{run_date}", "tolerance_usd": 1.0}},
     [20], None),
    # 47 — child of 20
    ("BLOCK_TRADE_POSITION_SPLIT",         "EXE",        "win-legacy-queue",
     {"executable": "AllocationEngine.exe", "mode": "BLOCK_SPLIT", "rounding": "ROUND_DOWN"},
     [20], None),
    # 48 — child of 21
    ("NET_EXPOSURE_SUMMARY_REPORT",        "SQL",        "db-workers-queue",
     {"sql": "EXEC sp_GenerateNetExposureReport @RunDate = '{run_date}', @Funds = 'ALL'"},
     [21], None),
    # 49 — child of 21
    ("GROSS_EXPOSURE_SUMMARY_REPORT",      "SQL",        "db-workers-queue",
     {"sql": "EXEC sp_GenerateGrossExposureReport @RunDate = '{run_date}'"},
     [21], None),
    # 50 — child of 22
    ("GICS_SECTOR_CLASSIFICATION",         "SQL",        "db-workers-queue",
     {"sql": "EXEC sp_ClassifyGICSSectors @RunDate = '{run_date}', @Level = 'SUB_INDUSTRY'"},
     [22], None),
    # 51 — child of 22
    ("CUSTOM_SECTOR_OVERRIDE_APPLICATION", "SQL",        "db-workers-queue",
     {"sql": "EXEC sp_ApplyCustomSectorOverrides @RunDate = '{run_date}', @Override_Source = 'ANALYST'"},
     [22], None),
    # 52 — child of 23
    ("COUNTRY_RISK_CLASSIFICATION",        "SQL",        "db-workers-queue",
     {"sql": "EXEC sp_ClassifyCountryRisk @RunDate = '{run_date}', @Framework = 'MSCI_EM'"},
     [23], None),
    # 53 — child of 23
    ("EMERGING_MARKET_EXPOSURE_CALC",      "STOREDPROC", "db-workers-queue",
     {"proc": "sp_CalcEMExposure", "params": {"run_date": "{run_date}", "threshold_pct": 20}},
     [23], None),
    # 54 — child of 24
    ("VAR_LOOKBACK_DATA_PREPARATION",      "SQL",        "db-workers-queue",
     {"sql": "EXEC sp_PrepareVaRLookbackData @RunDate = '{run_date}', @Window = 500"},
     [24], None),
    # 55 — child of 24
    ("STRESS_SCENARIO_PARAMETERS_LOAD",    "SQL",        "db-workers-queue",
     {"sql": "EXEC sp_LoadStressScenarios @Scenarios = '2008_CRISIS,COVID_2020,RATE_SHOCK_200BP,USD_CRASH'"},
     [24], None),
    # 56 — child of 28
    ("FORM_13F_POSITION_EXTRACT",          "SQL",        "db-workers-queue",
     {"sql": "EXEC sp_Extract13FPositions @RunDate = '{run_date}', @Threshold_USD = 100000000"},
     [28], None),
    # 57 — child of 28
    ("MIFID_TRANSACTION_REPORT_PREPARE",   "STOREDPROC", "db-workers-queue",
     {"proc": "sp_PrepareMiFIDTransactionReport", "params": {"run_date": "{run_date}", "version": "MIFID_II"}},
     [28], None),
    # 58 — child of 32
    ("INDEX_WEIGHT_NORMALIZATION",         "SQL",        "db-workers-queue",
     {"sql": "EXEC sp_NormalizeIndexWeights @RunDate = '{run_date}', @Method = 'FLOAT_ADJUSTED'"},
     [32], None),
    # 59 — children of 32 + 33
    ("ACTIVE_WEIGHT_DEVIATION_CALC",       "STOREDPROC", "db-workers-queue",
     {"proc": "sp_CalcActiveWeightDeviations", "params": {"run_date": "{run_date}", "benchmark": "SPX"}},
     [32, 33], None),

    # ═══ LEVEL 4 ═════════════════════════════════════════════════════════════
    # 60 — child of 35
    ("TOTAL_FUND_NAV_COMPUTATION",         "EXE",        "linux-containers-queue",
     {"executable": "NAVEngine", "calc_type": "FULL", "valuation_point": "16:00 NY", "funds": "ALL"},
     [35], None),
    # 61 — child of 35
    ("SHARE_CLASS_NAV_ALLOCATION",         "STOREDPROC", "db-workers-queue",
     {"proc": "sp_AllocateShareClassNAV", "params": {"run_date": "{run_date}", "expense_accrual": True}},
     [35], None),
    # 62 — children of 35 + 33
    ("PERFORMANCE_ATTRIBUTION_RUN",        "EXE",        "linux-containers-queue",
     {"executable": "FactSetAnalytics", "model": "BRINSON_FACHLER", "attribution_level": "GICS_SECTOR"},
     [35, 33], None),
    # 63 — child of 40
    ("MODIFIED_DURATION_WEIGHTED_YIELD",   "SQL",        "db-workers-queue",
     {"sql": "EXEC sp_CalcModifiedDurationWeightedYield @RunDate = '{run_date}'"},
     [40], None),
    # 64 — child of 40
    ("CONVEXITY_AND_SENSITIVITY_CALC",     "STOREDPROC", "db-workers-queue",
     {"proc": "sp_CalcConvexitySensitivity", "params": {"run_date": "{run_date}", "shock_bps": 100}},
     [40], None),
    # 65 — child of 40
    ("KEY_RATE_DURATION_MAPPING",          "STOREDPROC", "db-workers-queue",
     {"proc": "sp_MapKeyRateDurations", "params": {"run_date": "{run_date}", "tenors": ["2Y", "5Y", "10Y", "30Y"]}},
     [40], None),
    # 66 — child of 43
    ("ISSUER_CONCENTRATION_BREACH_CHECK",  "SQL",        "db-workers-queue",
     {"sql": "EXEC sp_CheckIssuerConcentrationBreaches @RunDate = '{run_date}', @Limit_Pct = 5"},
     [43], None),
    # 67 — child of 43
    ("CREDIT_VALUE_AT_RISK_CALCULATION",   "EXE",        "linux-containers-queue",
     {"executable": "CreditRiskEngine", "model": "KMV_MERTON", "confidence": 0.99, "horizon_days": 10},
     [43], None),
    # 68 — child of 43
    ("CREDIT_RATING_DOWNGRADE_SCAN",       "SQL",        "db-workers-queue",
     {"sql": "EXEC sp_ScanForRatingDowngrades @RunDate = '{run_date}', @AlertOnWatchlist = 1"},
     [43], None),
    # 69 — child of 45
    ("DTC_SETTLEMENT_DELIVERY_INSTRUCT",   "EXE",        "network-io-queue",
     {"executable": "DTCCConnector.exe", "transaction_type": "DO", "account": "00PRIME", "network": "DTC"},
     [45], None),
    # 70 — child of 45
    ("EUROCLEAR_SETTLEMENT_INSTRUCT",      "EXE",        "network-io-queue",
     {"executable": "EuroclearConnector.exe", "message_type": "ISO15022_MT541", "account": "EU_CUSTODY"},
     [45], None),
    # 71 — child of 45
    ("SWIFT_MT543_RECEIPT_DELIVERY_SEND",  "EXE",        "network-io-queue",
     {"executable": "SWIFTConnector.exe", "message_type": "MT543", "bic": "SSBLUS33XXX"},
     [45], None),
    # 72 — child of 47
    ("ALLOCATION_CONFIRMATION_DISPATCH",   "EXE",        "win-legacy-queue",
     {"executable": "FIXConnector.exe", "message_type": "AllocationInstruction", "protocol": "FIX44"},
     [47], None),
    # 73 — child of 47
    ("AVERAGE_PRICE_WEIGHTED_COMPUTE",     "SQL",        "db-workers-queue",
     {"sql": "EXEC sp_ComputeWeightedAveragePrice @RunDate = '{run_date}', @Method = 'VWAP'"},
     [47], None),
    # 74 — children of 46 + 47
    ("POST_ALLOCATION_RECONCILIATION",     "STOREDPROC", "db-workers-queue",
     {"proc": "sp_PostAllocationRecon", "params": {"run_date": "{run_date}", "tolerance_usd": 100}},
     [46, 47], None),
    # 75 — children of 48 + 59
    ("BARRA_FACTOR_EXPOSURE_DECOMPOSE",    "EXE",        "linux-containers-queue",
     {"executable": "BarraAnalytics", "model": "USE4", "factors": "ALL", "date": "{run_date}"},
     [48, 59], None),
    # 76 — child of 48
    ("BETA_ADJUSTED_MARKET_EXPOSURE",      "SQL",        "db-workers-queue",
     {"sql": "EXEC sp_CalcBetaAdjustedExposure @RunDate = '{run_date}', @Benchmark = 'SPX'"},
     [48], None),
    # 77 — child of 50
    ("GICS_SECTOR_WEIGHT_VERIFICATION",    "SQL",        "db-workers-queue",
     {"sql": "EXEC sp_VerifyGICSSectorWeights @RunDate = '{run_date}', @Tolerance = 0.001"},
     [50], None),
    # 78 — children of 50 + 51
    ("SECTOR_DRIFT_REBALANCE_ALERT",       "SHELL",      "linux-containers-queue",
     {"cmd": "python3 sector_drift.py --date {run_date} --threshold 2.5 --alert-channel portfolio-mgmt"},
     [50, 51], None),
    # 79 — children of 54 + 67
    ("CREDIT_VAR_LIMIT_BREACH_CHECK",      "SQL",        "db-workers-queue",
     {"sql": "EXEC sp_CheckCreditVaRLimits @RunDate = '{run_date}', @Escalate = 1"},
     [54, 67], None),
    # 80 — child of 54
    ("VAR_HISTORICAL_SIMULATION_RUN",      "EXE",        "linux-containers-queue",
     {"executable": "RiskEngine", "method": "HISTORICAL_SIM", "window": 500, "confidence": 0.99},
     [54], None),
    # 81 — child of 55
    ("STRESS_TEST_PORTFOLIO_IMPACT_RUN",   "EXE",        "linux-containers-queue",
     {"executable": "RiskEngine", "mode": "STRESS", "scenarios": ["2008_CRISIS", "COVID_2020", "RATE_SHOCK_200BP"]},
     [55], None),
    # 82 — child of 56
    ("FORM_13F_XML_GENERATION",            "EXE",        "win-legacy-queue",
     {"executable": "SECFilingTool.exe", "form": "13F-HR", "output_format": "XML", "schema": "SEC_EDGAR_V2"},
     [56], None),
    # 83 — child of 57
    ("MIFID_TRADE_REPORT_VALIDATION",      "EXE",        "linux-containers-queue",
     {"executable": "MiFIDValidator.exe", "schema": "ESMA_RTS_22", "reject_on_error": True},
     [57], None),
    # 84 — children of 62 + 59
    ("BENCHMARK_ACTIVE_RETURN_COMPUTATION","STOREDPROC", "db-workers-queue",
     {"proc": "sp_ComputeBenchmarkActiveReturn", "params": {"run_date": "{run_date}", "gross_of_fees": True}},
     [62, 59], None),

    # ═══ LEVEL 5 ═════════════════════════════════════════════════════════════
    # 85 — children of 60 + 61
    ("FUND_NAV_SIGN_OFF_AND_APPROVAL",     "SHELL",      "infra-core-queue",
     {"cmd": "python3 nav_signoff.py --date {run_date} --approvers fa_team,risk_team --dual_control"},
     [60, 61], None),
    # 86 — child of 60
    ("NAV_DISSEMINATION_TO_INVESTORS",     "SHELL",      "network-io-queue",
     {"cmd": "python3 disseminate_nav.py --date {run_date} --channels swift,client_portal,email"},
     [60], None),
    # 87 — child of 61
    ("UNIT_PRICE_PUBLICATION",             "SHELL",      "network-io-queue",
     {"cmd": "python3 publish_unit_price.py --date {run_date} --funds ALL --format ISO20022"},
     [61], None),
    # 88 — child of 61
    ("SUBSCRIPTION_REDEMPTION_PRICE_SET",  "STOREDPROC", "db-workers-queue",
     {"proc": "sp_SetSubscriptionRedemptionPrice", "params": {"run_date": "{run_date}", "cutoff": "15:00_NY"}},
     [61], None),
    # 89 — children of 69 + 70
    ("SETTLEMENT_DELIVERY_STATUS_POLL",    "SHELL",      "linux-containers-queue",
     {"cmd": "python3 poll_settlement.py --date {run_date} --venues DTC,EUROCLEAR --timeout-hours 8"},
     [69, 70], None),
    # 90 — child of 71
    ("CUSTODIAN_SETTLEMENT_CONFIRM_RECV",  "EXE",        "network-io-queue",
     {"executable": "SWIFTConnector.exe", "message_type": "MT544", "auto_affirm": True},
     [71], None),
    # 91 — child of 72
    ("CLIENT_TRADE_CONFIRM_DISPATCH",      "EXE",        "win-legacy-queue",
     {"executable": "ClientConfirmEngine.exe", "format": "PDF", "delivery": "EMAIL,PORTAL"},
     [72], None),
    # 92 — children of 72 + 73
    ("REGULATORY_ALLOCATION_AUDIT_LOG",    "SQL",        "db-workers-queue",
     {"sql": "EXEC sp_LogAllocationAuditTrail @RunDate = '{run_date}', @Regulator = 'SEC'"},
     [72, 73], None),
    # 93 — child of 80 (avoid level-6 via 79)
    ("RISK_DASHBOARD_POSITION_REFRESH",    "SHELL",      "linux-containers-queue",
     {"cmd": "python3 refresh_risk_dashboard.py --date {run_date} --dashboard RISK_MONITOR"},
     [80], None),
    # 94 — child of 81 (avoid level-6 via 79)
    ("RISK_MANAGEMENT_REPORT_PUBLISH",     "SHELL",      "linux-containers-queue",
     {"cmd": "python3 publish_risk_report.py --date {run_date} --recipients cro,risk_committee --format PDF"},
     [81], None),
    # 95 — child of 82
    ("FORM_13F_SEC_SUBMISSION",            "EXE",        "network-io-queue",
     {"executable": "EDGARFilingAgent.exe", "form": "13F-HR", "submission_type": "LIVE", "cik": "0001234567"},
     [82], None),
    # 96 — child of 83
    ("MIFID_REPORT_ARM_SUBMISSION",        "EXE",        "network-io-queue",
     {"executable": "ARMConnector.exe", "arm_provider": "DTCC_GTR", "report_type": "TRADE", "protocol": "REST"},
     [83], None),
    # 97 — child of 78
    ("PORTFOLIO_REBALANCE_ORDER_TRIGGER",  "EXE",        "win-legacy-queue",
     {"executable": "OMS_OrderRouter.exe", "order_type": "REBALANCE", "auto_approve": False},
     [78], None),
    # 98 — child of 78 only (avoid level-6 via 79)
    ("COMPLIANCE_INVESTMENT_BREACH_NOTIFY","SHELL",      "infra-core-queue",
     {"cmd": "python3 compliance_notify.py --date {run_date} --recipients compliance,pm,cio --escalate"},
     [78], None),
    # 99 — child of 62 (PERFORMANCE_ATTRIBUTION_RUN, level 4)
    ("INVESTOR_PERFORMANCE_NEWSLETTER",    "SHELL",      "linux-containers-queue",
     {"cmd": "python3 generate_newsletter.py --date {run_date} --template monthly_perf --format HTML,PDF"},
     [62], None),
]

# Retry policies by job type
RETRY_POLICY = {
    "SQL":        {"max_attempts": 3, "initial_interval": "30s",  "backoff_coefficient": 2.0},
    "SHELL":      {"max_attempts": 2, "initial_interval": "60s",  "backoff_coefficient": 1.5},
    "FILEWATCHER":{"max_attempts": 1, "initial_interval": "300s", "backoff_coefficient": 1.0},
    "EXE":        {"max_attempts": 3, "initial_interval": "120s", "backoff_coefficient": 2.0},
    "STOREDPROC": {"max_attempts": 3, "initial_interval": "30s",  "backoff_coefficient": 2.0},
}

USE_CALENDAR_VALIDATION = {
    "SQL": True, "SHELL": False, "FILEWATCHER": False, "EXE": True, "STOREDPROC": True,
}


def seed(db_path: str):
    conn = sqlite3.connect(db_path)
    cur  = conn.cursor()

    print("Truncating tables…")
    cur.execute("DELETE FROM job_dependencies")
    cur.execute("DELETE FROM daily_job_runs")
    cur.execute("DELETE FROM job_definitions")
    cur.execute("DELETE FROM sqlite_sequence WHERE name IN ('job_definitions','job_dependencies','daily_job_runs')")

    print(f"Inserting {len(JOBS)} job definitions…")
    job_ids = []
    for idx, (name, jtype, queue, payload, _parents, sched) in enumerate(JOBS):
        jid = f"JOB_{idx+1:03d}_{name}"
        rp  = RETRY_POLICY[jtype]
        cur.execute(
            """
            INSERT INTO job_definitions
              (job_id, job_type, target_queue, retry_policy, payload, schedule_time, use_calendar_validation)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                jid,
                jtype,
                queue,
                json.dumps(rp),
                json.dumps(payload),
                sched,
                1 if USE_CALENDAR_VALIDATION[jtype] else 0,
            ),
        )
        job_ids.append(jid)

    print("Inserting dependencies…")
    for idx, (_name, _jtype, _queue, _payload, parents, _sched) in enumerate(JOBS):
        child_id = job_ids[idx]
        for pidx in parents:
            parent_id = job_ids[pidx]
            cur.execute(
                "INSERT INTO job_dependencies (job_id, depends_on_job_id) VALUES (?, ?)",
                (child_id, parent_id),
            )

    conn.commit()
    conn.close()

    # Verify depth doesn't exceed 5
    from collections import deque
    children_map = {i: [] for i in range(len(JOBS))}
    parents_map  = {i: [] for i in range(len(JOBS))}
    for idx, (*_, parents, _sched) in enumerate(JOBS):
        for p in parents:
            children_map[p].append(idx)
            parents_map[idx].append(p)

    roots = [i for i in range(len(JOBS)) if not parents_map[i]]
    depths = [-1] * len(JOBS)
    q = deque()
    for r in roots:
        depths[r] = 1
        q.append(r)
    max_depth = 1
    while q:
        cur_idx = q.popleft()
        for child in children_map[cur_idx]:
            d = depths[cur_idx] + 1
            if depths[child] < d:
                depths[child] = d
                max_depth = max(max_depth, d)
                q.append(child)

    print(f"\nInserted {len(JOBS)} jobs — max hierarchy depth: {max_depth}")
    print(f"Root jobs: {len(roots)}")
    for lvl in range(1, max_depth + 1):
        count = sum(1 for d in depths if d == lvl)
        print(f"  Level {lvl}: {count} jobs")


if __name__ == "__main__":
    db = sys.argv[1] if len(sys.argv) > 1 else DB
    seed(db)
    print("\nDone — restart the API server and workers to pick up the new DAG.")
