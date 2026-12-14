package com.eason.worldcup.service;

import com.eason.worldcup.model.Competition;
import com.eason.worldcup.model.HandicapProbability;
import com.eason.worldcup.model.HeadToHeadMatchResponse;
import com.eason.worldcup.model.HeadToHeadOverviewResponse;
import com.eason.worldcup.model.HistoricalMatch;
import com.eason.worldcup.model.HistoricalMatchType;
import com.eason.worldcup.model.MatchPredictionResponse;
import com.eason.worldcup.model.MatchSchedule;
import com.eason.worldcup.model.ModelOverviewResponse;
import com.eason.worldcup.model.PredictionQueryResponse;
import com.eason.worldcup.model.RecommendationBacktestResponse;
import com.eason.worldcup.model.ScoreBacktestMatch;
import com.eason.worldcup.model.ScoreProbability;
import com.eason.worldcup.model.SportteryHistoricalOddsRefreshResponse;
import com.eason.worldcup.model.ThreeWayProbability;
import com.eason.worldcup.model.TotalGoalsProbability;
import com.eason.worldcup.model.UserConfig;
import com.eason.worldcup.util.ApplicationTime;
import com.eason.worldcup.util.ClubTeamNameTranslator;
import com.eason.worldcup.util.PoissonRandom;
import org.springframework.beans.BeanUtils;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.text.Normalizer;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.SplittableRandom;
import java.util.function.BiConsumer;
import java.util.function.BiPredicate;

@Service
public class PredictionService {

    private static final int[] HANDICAPS = {-3, -2, -1, 1, 2, 3};

    private static final long BACKTEST_MARKET_DATE_END_OFFSET_DAYS = 1L;

    private static final Map<Competition, CompetitionBacktestPeriod> COMPETITION_BACKTEST_PERIODS = Map.ofEntries(
            Map.entry(Competition.WORLD_CUP, new CompetitionBacktestPeriod(
                    LocalDate.of(2022, 11, 20), LocalDate.of(2022, 12, 18),
                    LocalDate.of(2026, 6, 11), LocalDate.of(2026, 7, 19))),
            Map.entry(Competition.EUROPEAN_CHAMPIONSHIP, new CompetitionBacktestPeriod(
                    LocalDate.of(2021, 6, 11), LocalDate.of(2021, 7, 11),
                    LocalDate.of(2024, 6, 14), LocalDate.of(2024, 7, 14))),
            Map.entry(Competition.COPA_AMERICA, new CompetitionBacktestPeriod(
                    LocalDate.of(2019, 6, 14), LocalDate.of(2019, 7, 7),
                    LocalDate.of(2024, 6, 20), LocalDate.of(2024, 7, 14))),
            Map.entry(Competition.CLUB_WORLD_CUP, new CompetitionBacktestPeriod(
                    LocalDate.of(2023, 12, 12), LocalDate.of(2023, 12, 22),
                    LocalDate.of(2025, 6, 14), LocalDate.of(2025, 7, 13))),
            Map.entry(Competition.EUROPA_LEAGUE, new CompetitionBacktestPeriod(
                    LocalDate.of(2025, 7, 10), LocalDate.of(2026, 5, 20),
                    LocalDate.of(2026, 7, 9), LocalDate.of(2027, 5, 26))),
            Map.entry(Competition.CHAMPIONS_LEAGUE, new CompetitionBacktestPeriod(
                    LocalDate.of(2025, 7, 8), LocalDate.of(2026, 5, 30),
                    LocalDate.of(2026, 7, 7), LocalDate.of(2027, 6, 5))),
            Map.entry(Competition.PREMIER_LEAGUE, new CompetitionBacktestPeriod(
                    LocalDate.of(2025, 8, 15), LocalDate.of(2026, 5, 24),
                    LocalDate.of(2026, 8, 21), LocalDate.of(2027, 5, 30))),
            Map.entry(Competition.LA_LIGA, new CompetitionBacktestPeriod(
                    LocalDate.of(2025, 8, 15), LocalDate.of(2026, 5, 24),
                    LocalDate.of(2026, 8, 15), LocalDate.of(2027, 5, 30))),
            Map.entry(Competition.SERIE_A, new CompetitionBacktestPeriod(
                    LocalDate.of(2025, 8, 10), LocalDate.of(2026, 5, 24),
                    LocalDate.of(2026, 8, 9), LocalDate.of(2027, 5, 30))),
            Map.entry(Competition.BUNDESLIGA, new CompetitionBacktestPeriod(
                    LocalDate.of(2025, 8, 22), LocalDate.of(2026, 5, 16),
                    LocalDate.of(2026, 8, 28), LocalDate.of(2027, 5, 22))),
            Map.entry(Competition.LIGUE_1, new CompetitionBacktestPeriod(
                    LocalDate.of(2025, 8, 15), LocalDate.of(2026, 5, 16),
                    LocalDate.of(2026, 8, 20), LocalDate.of(2027, 5, 29))),
            Map.entry(Competition.PRIMEIRA_LIGA, new CompetitionBacktestPeriod(
                    LocalDate.of(2025, 8, 8), LocalDate.of(2026, 5, 17),
                    LocalDate.of(2026, 8, 7), LocalDate.of(2027, 5, 16))),
            Map.entry(Competition.EREDIVISIE, new CompetitionBacktestPeriod(
                    LocalDate.of(2025, 8, 8), LocalDate.of(2026, 5, 17),
                    LocalDate.of(2026, 8, 7), LocalDate.of(2027, 5, 23))),
            Map.entry(Competition.ARGENTINE_PRIMERA_DIVISION, new CompetitionBacktestPeriod(
                    LocalDate.of(2025, 1, 24), LocalDate.of(2025, 12, 13),
                    LocalDate.of(2026, 1, 25), LocalDate.of(2026, 12, 13))),
            Map.entry(Competition.SWEDISH_ALLSVENSKAN, new CompetitionBacktestPeriod(
                    LocalDate.of(2025, 3, 29), LocalDate.of(2025, 11, 9),
                    LocalDate.of(2026, 4, 4), LocalDate.of(2026, 11, 29))),
            Map.entry(Competition.FINNISH_VEIKKAUSLIIGA, new CompetitionBacktestPeriod(
                    LocalDate.of(2025, 4, 5), LocalDate.of(2025, 11, 9),
                    LocalDate.of(2026, 4, 4), LocalDate.of(2026, 11, 8))),
            Map.entry(Competition.K_LEAGUE_1, new CompetitionBacktestPeriod(
                    LocalDate.of(2025, 2, 15), LocalDate.of(2025, 11, 30),
                    LocalDate.of(2026, 2, 28), LocalDate.of(2026, 12, 6))));

    private final DataRepository dataRepository;

    private final TeamStrengthService teamStrengthService;

    private final SportteryMarketSelectionService sportteryMarketSelectionService;

    @Value("${worldcup.simulation-count:50000}")
    private int defaultSimulationCount;

    @Value("${worldcup.handicap-smoothing-factor:0.274}")
    private double handicapSmoothingFactor;

    @Value("${worldcup.handicap-max-smoothing:0.685}")
    private double handicapMaxSmoothing;

    public PredictionService(
            DataRepository dataRepository,
            TeamStrengthService teamStrengthService,
            SportteryMarketSelectionService sportteryMarketSelectionService) {
        this.dataRepository = dataRepository;
        this.teamStrengthService = teamStrengthService;
        this.sportteryMarketSelectionService = sportteryMarketSelectionService;
    }

    public void clearDynamicModelCaches() {
        teamStrengthService.clearDynamicModelCaches();
    }

    public PredictionQueryResponse queryByDate(LocalDate date, Integer simulations) {
        return queryByDate(date, simulations, null, null, null);
    }

    public PredictionQueryResponse queryByDate(LocalDate date, Integer simulations, Double hostTeamGoalFactor, Double seedTeamGoalFactor, Double handicapSmoothingFactor) {
        return queryByDate(
                Competition.WORLD_CUP,
                date,
                simulations,
                hostTeamGoalFactor,
                seedTeamGoalFactor,
                handicapSmoothingFactor);
    }

    public PredictionQueryResponse queryByDate(
            Competition competition,
            LocalDate date,
            Integer simulations,
            Double hostTeamGoalFactor,
            Double seedTeamGoalFactor,
            Double handicapSmoothingFactor) {
        return queryByDate(
                competition,
                date,
                simulations,
                hostTeamGoalFactor,
                seedTeamGoalFactor,
                null,
                handicapSmoothingFactor);
    }

    public PredictionQueryResponse queryByDate(
            Competition competition,
            LocalDate date,
            Integer simulations,
            Double hostTeamGoalFactor,
            Double seedTeamGoalFactor,
            Double homeTeamGoalFactor,
            Double handicapSmoothingFactor) {
        return queryByDate(
                competition,
                date,
                simulations,
                hostTeamGoalFactor,
                seedTeamGoalFactor,
                homeTeamGoalFactor,
                handicapSmoothingFactor,
                null,
                null,
                null);
    }

    public PredictionQueryResponse queryByDate(
            Competition competition,
            LocalDate date,
            Integer simulations,
            Double hostTeamGoalFactor,
            Double seedTeamGoalFactor,
            Double homeTeamGoalFactor,
            Double handicapSmoothingFactor,
            Double officialMatchWeight,
            Double internationalFriendlyWeight,
            Double clubFriendlyWeight) {
        Competition effectiveCompetition = competition == null ? Competition.WORLD_CUP : competition;
        int simulationCount = normalizeSimulationCount(simulations);
        double effectiveHandicapSmoothingFactor = normalizeHandicapSmoothingFactor(handicapSmoothingFactor);
        List<MatchSchedule> scheduleCandidates = dataRepository.findSchedulesByDate(date, effectiveCompetition)
                .stream()
                .map(this::protectHistoricalOdds)
                .toList();
        sportteryMarketSelectionService.updateSelections(scheduleCandidates);
        List<MatchSchedule> schedules = deduplicateSchedules(scheduleCandidates);
        List<MatchPredictionResponse> matches = schedules.stream()
                .map(schedule -> predict(
                        schedule,
                        simulationCount,
                        date,
                        hostTeamGoalFactor,
                        seedTeamGoalFactor,
                        homeTeamGoalFactor,
                        effectiveHandicapSmoothingFactor,
                        officialMatchWeight,
                        internationalFriendlyWeight,
                        clubFriendlyWeight))
                .toList();
        PredictionQueryResponse response = new PredictionQueryResponse();
        response.setCompetition(effectiveCompetition);
        response.setDate(date);
        response.setSimulations(simulationCount);
        response.setTotal(matches.size());
        response.setMatches(matches);
        return response;
    }

    public RecommendationBacktestResponse queryRecommendationBacktest(
            Set<Competition> competitions,
            Integer simulations,
            Double hostTeamGoalFactor,
            Double seedTeamGoalFactor,
            Double handicapSmoothingFactor) {
        return queryRecommendationBacktest(
                competitions,
                simulations,
                hostTeamGoalFactor,
                seedTeamGoalFactor,
                null,
                handicapSmoothingFactor);
    }

    public RecommendationBacktestResponse queryRecommendationBacktest(
            Set<Competition> competitions,
            Integer simulations,
            Double hostTeamGoalFactor,
            Double seedTeamGoalFactor,
            Double homeTeamGoalFactor,
            Double handicapSmoothingFactor) {
        return queryRecommendationBacktest(
                competitions,
                simulations,
                hostTeamGoalFactor,
                seedTeamGoalFactor,
                homeTeamGoalFactor,
                handicapSmoothingFactor,
                false);
    }

    public RecommendationBacktestResponse queryRecommendationBacktest(
            Set<Competition> competitions,
            Integer simulations,
            Double hostTeamGoalFactor,
            Double seedTeamGoalFactor,
            Double homeTeamGoalFactor,
            Double handicapSmoothingFactor,
            boolean includePreviousEdition) {
        return queryRecommendationBacktest(
                competitions,
                simulations,
                hostTeamGoalFactor,
                seedTeamGoalFactor,
                homeTeamGoalFactor,
                handicapSmoothingFactor,
                includePreviousEdition,
                null,
                null,
                null);
    }

    public RecommendationBacktestResponse queryRecommendationBacktest(
            Set<Competition> competitions,
            Integer simulations,
            Double hostTeamGoalFactor,
            Double seedTeamGoalFactor,
            Double homeTeamGoalFactor,
            Double handicapSmoothingFactor,
            boolean includePreviousEdition,
            Double officialMatchWeight,
            Double internationalFriendlyWeight,
            Double clubFriendlyWeight) {
        return queryRecommendationBacktest(
                competitions,
                simulations,
                hostTeamGoalFactor,
                seedTeamGoalFactor,
                homeTeamGoalFactor,
                handicapSmoothingFactor,
                officialMatchWeight,
                internationalFriendlyWeight,
                clubFriendlyWeight,
                includePreviousEdition,
                Map.of(),
                null);
    }

    RecommendationBacktestResponse queryRecommendationBacktest(
            Set<Competition> competitions,
            Integer simulations,
            Double hostTeamGoalFactor,
            Double seedTeamGoalFactor,
            Double homeTeamGoalFactor,
            Double handicapSmoothingFactor,
            Double officialMatchWeight,
            Double internationalFriendlyWeight,
            Double clubFriendlyWeight,
            boolean includePreviousEdition,
            Map<Competition, UserConfig.ModelFactors> modelFactorsByCompetition,
            BiConsumer<Integer, Integer> progressConsumer) {
        int simulationCount = normalizeSimulationCount(simulations);
        List<MatchSchedule> completedSchedules = findCompletedBacktestSchedules(
                competitions, includePreviousEdition, null, ApplicationTime.today());
        List<MatchSchedule> sportterySchedules = completedSchedules.stream()
                .filter(schedule -> schedule.getSportteryMatchId() != null && !schedule.getSportteryMatchId().isBlank())
                .toList();
        List<MatchSchedule> oddsSchedules = sportterySchedules.stream()
                .filter(schedule -> schedule.getSportteryNormalOdds() != null
                        || schedule.getSportteryHandicapOdds() != null
                        || schedule.getSportteryTotalGoalsOdds() != null)
                .sorted(Comparator
                        .comparing(
                                MatchSchedule::getMatchDate,
                                Comparator.nullsLast(Comparator.reverseOrder()))
                        .thenComparing(
                                MatchSchedule::getKickoffTime,
                                 Comparator.nullsLast(Comparator.reverseOrder())))
                .toList();
        int totalMatchCount = oddsSchedules.size();
        notifyBacktestProgress(progressConsumer, 0, totalMatchCount);
        List<MatchPredictionResponse> matches = new ArrayList<>(totalMatchCount);
        for (int index = 0; index < totalMatchCount; index++) {
            MatchSchedule schedule = oddsSchedules.get(index);
            UserConfig.ModelFactors competitionFactors = resolveBacktestModelFactors(
                    schedule.getCompetition(),
                    modelFactorsByCompetition);
            matches.add(predict(
                    schedule,
                    simulationCount,
                    schedule.getMatchDate(),
                    resolveModelFactor(
                            competitionFactors == null ? null : competitionFactors.getHostTeamGoalFactor(),
                            hostTeamGoalFactor),
                    resolveModelFactor(
                            competitionFactors == null ? null : competitionFactors.getSeedTeamGoalFactor(),
                            seedTeamGoalFactor),
                    resolveModelFactor(
                            competitionFactors == null ? null : competitionFactors.getHomeTeamGoalFactor(),
                            homeTeamGoalFactor),
                    normalizeHandicapSmoothingFactor(resolveModelFactor(
                            competitionFactors == null ? null : competitionFactors.getHandicapSmoothingFactor(),
                            handicapSmoothingFactor)),
                    resolveModelFactor(
                            competitionFactors == null ? null : competitionFactors.getOfficialMatchWeight(),
                            officialMatchWeight),
                    resolveModelFactor(
                            competitionFactors == null ? null : competitionFactors.getInternationalFriendlyWeight(),
                            internationalFriendlyWeight),
                    resolveModelFactor(
                            competitionFactors == null ? null : competitionFactors.getClubFriendlyWeight(),
                            clubFriendlyWeight)));
            notifyBacktestProgress(progressConsumer, index + 1, totalMatchCount);
        }

        RecommendationBacktestResponse response = new RecommendationBacktestResponse();
        response.setCompletedMatchCount(completedSchedules.size());
        response.setSportteryCompletedMatchCount(sportterySchedules.size());
        response.setOddsMatchCount(oddsSchedules.size());
        response.setMatches(matches);
        return response;
    }

    public List<ScoreBacktestMatch> queryScoreBacktest(
            Competition competition,
            boolean includePreviousEdition,
            LocalDate from,
            LocalDate through,
            Integer simulations,
            UserConfig.ModelFactors modelFactors) {
        LocalDate today = ApplicationTime.today();
        LocalDate endDate = through != null && through.isBefore(today) ? through : today;
        List<MatchSchedule> schedules = findCompletedBacktestSchedules(
                Set.of(competition), includePreviousEdition, from, endDate);
        return schedules.stream()
                .sorted(Comparator.comparing(MatchSchedule::getMatchDate).thenComparing(MatchSchedule::getMatchId))
                .map(schedule -> {
                    var expectedGoals = teamStrengthService.calculateCurrentExpectedGoals(
                            schedule, schedule.getMatchDate(), modelFactors.getHostTeamGoalFactor(),
                            modelFactors.getSeedTeamGoalFactor(), modelFactors.getHomeTeamGoalFactor(),
                            modelFactors.getOfficialMatchWeight(), modelFactors.getInternationalFriendlyWeight(),
                            modelFactors.getClubFriendlyWeight());
                    List<ScoreProbability> topScores = List.of();
                    if (simulations != null) {
                        int count = normalizeSimulationCount(simulations);
                        topScores = toTopScoreProbabilities(simulateScores(schedule, expectedGoals, count), count, 3);
                    }
                    return new ScoreBacktestMatch(schedule.getMatchId(), schedule.getMatchDate(),
                            schedule.getHomeScore(), schedule.getAwayScore(), expectedGoals.getHomeGoals(),
                            expectedGoals.getAwayGoals(), topScores);
                })
                .toList();
    }

    private List<MatchSchedule> findCompletedBacktestSchedules(
            Set<Competition> competitions, boolean includePreviousEdition, LocalDate from, LocalDate through) {
        List<MatchSchedule> candidates = dataRepository.getSchedules().stream()
                .filter(schedule -> competitions == null || competitions.isEmpty()
                        || competitions.stream().anyMatch(competition -> competition.includes(schedule.getCompetition())))
                .filter(schedule -> isWithinRecommendationBacktestRange(schedule, through, includePreviousEdition))
                .filter(schedule -> from == null || !schedule.getMatchDate().isBefore(from))
                .filter(schedule -> "COMPLETED".equalsIgnoreCase(schedule.getStatus()))
                .filter(schedule -> schedule.getHomeScore() != null && schedule.getAwayScore() != null)
                .map(this::copyForBacktest)
                .toList();
        // 初盘已入库的场次按原始盘口结算，避免刷新缓存后混用不同时间的赔率
        sportteryMarketSelectionService.applyCachedSelections(candidates.stream()
                .filter(schedule -> !SportteryMarketSelectionService.hasBundledHistoricalOdds(schedule))
                .toList());
        return deduplicateSchedules(candidates);
    }

    private MatchSchedule protectHistoricalOdds(MatchSchedule schedule) {
        return SportteryMarketSelectionService.hasBundledHistoricalOdds(schedule)
                ? copyForBacktest(schedule)
                : schedule;
    }

    // 缓存匹配会清空再替换盘口字段，每个任务独立持有赛程，赔率对象本身只读
    private MatchSchedule copyForBacktest(MatchSchedule schedule) {
        MatchSchedule copy = new MatchSchedule();
        BeanUtils.copyProperties(schedule, copy);
        return copy;
    }

    UserConfig.ModelFactors resolveBacktestModelFactors(
            Competition competition,
            Map<Competition, UserConfig.ModelFactors> modelFactorsByCompetition) {
        if (competition == null || modelFactorsByCompetition == null) {
            return null;
        }
        return modelFactorsByCompetition.get(competition.getDisplayCompetition());
    }

    private Double resolveModelFactor(Double competitionValue, Double fallbackValue) {
        return competitionValue == null || !Double.isFinite(competitionValue)
                ? fallbackValue
                : competitionValue;
    }

    private void notifyBacktestProgress(
            BiConsumer<Integer, Integer> progressConsumer,
            int processedMatchCount,
            int totalMatchCount) {
        if (progressConsumer != null) {
            progressConsumer.accept(processedMatchCount, totalMatchCount);
        }
    }

    public SportteryHistoricalOddsRefreshResponse refreshHistoricalOdds(
            LocalDate startDate,
            LocalDate endDate) {
        return refreshHistoricalOdds(startDate, endDate, Set.of());
    }

    public SportteryHistoricalOddsRefreshResponse refreshHistoricalOdds(
            LocalDate startDate,
            LocalDate endDate,
            Set<Competition> competitions) {
        Set<Competition> targetCompetitions = competitions == null ? Set.of() : Set.copyOf(competitions);
        SportteryHistoricalOddsRefreshResponse response =
                sportteryMarketSelectionService.refreshHistoricalRange(
                        startDate,
                        endDate,
                        targetCompetitions);
        List<MatchSchedule> schedules = dataRepository.getSchedules().stream()
                .filter(schedule -> schedule.getMatchDate() != null)
                .filter(schedule -> targetCompetitions.isEmpty()
                        || targetCompetitions.stream().anyMatch(competition -> competition.includes(schedule.getCompetition())))
                .filter(schedule -> !schedule.getMatchDate().isBefore(startDate))
                .filter(schedule -> !schedule.getMatchDate().isAfter(endDate))
                .filter(schedule -> "COMPLETED".equalsIgnoreCase(schedule.getStatus()))
                .map(this::protectHistoricalOdds)
                .toList();
        int matchedScheduleCount = sportteryMarketSelectionService.applyCachedSelections(schedules);
        int matchedOddsScheduleCount = (int) schedules.stream()
                .filter(schedule -> schedule.getSportteryNormalOdds() != null
                        || schedule.getSportteryHandicapOdds() != null
                        || schedule.getSportteryTotalGoalsOdds() != null)
                .count();
        response.setScheduleCount(schedules.size());
        response.setMatchedScheduleCount(matchedScheduleCount);
        response.setMatchedOddsScheduleCount(matchedOddsScheduleCount);
        return response;
    }

    boolean isWithinRecommendationBacktestRange(
            MatchSchedule schedule,
            LocalDate backtestEndDate,
            boolean includePreviousEdition) {
        if (schedule.getCompetition() == null || schedule.getMatchDate() == null) {
            return false;
        }
        CompetitionBacktestPeriod period = resolveCompetitionBacktestPeriod(schedule.getCompetition());
        if (period == null) {
            return false;
        }
        LocalDate backtestStartDate = includePreviousEdition
                ? period.previousStartDate()
                : period.currentStartDate();
        LocalDate marketDataEndDate = period.currentEndDate().plusDays(BACKTEST_MARKET_DATE_END_OFFSET_DAYS);
        LocalDate effectiveEndDate = marketDataEndDate.isAfter(backtestEndDate)
                ? backtestEndDate
                : marketDataEndDate;
        return !backtestStartDate.isAfter(effectiveEndDate)
                && !schedule.getMatchDate().isBefore(backtestStartDate)
                && !schedule.getMatchDate().isAfter(effectiveEndDate);
    }

    CompetitionBacktestPeriod resolveCompetitionBacktestPeriod(Competition competition) {
        if (competition == Competition.UEFA_NATIONS_LEAGUE) {
            LocalDate currentStart = competition.getSeasonStartDate(ApplicationTime.today());
            return new CompetitionBacktestPeriod(currentStart.minusYears(2), currentStart.minusDays(1),
                    currentStart, currentStart.plusYears(2).minusDays(1));
        }
        return COMPETITION_BACKTEST_PERIODS.get(competition);
    }

    public ModelOverviewResponse overview() {
        return overview(Competition.WORLD_CUP, false);
    }

    public ModelOverviewResponse overview(Competition competition) {
        return overview(competition, false);
    }

    public ModelOverviewResponse overview(Competition competition, boolean includePreviousEdition) {
        Competition effectiveCompetition = competition == null ? Competition.WORLD_CUP : competition;
        List<MatchSchedule> schedules = dataRepository.getSchedules(effectiveCompetition);
        List<MatchSchedule> rangeSchedules = deduplicateSchedules(schedules.stream()
                .filter(schedule -> isWithinConfiguredBacktestRange(schedule, includePreviousEdition))
                .toList());
        ModelOverviewResponse response = new ModelOverviewResponse();
        response.setCompetition(effectiveCompetition);
        response.setCompetitionName(effectiveCompetition.getDisplayName());
        response.setHistoricalMatchCount(teamStrengthService.countHistoricalMatches(effectiveCompetition));
        response.setScheduleMatchCount(rangeSchedules.size());
        response.setCompletedMatchCount((int) rangeSchedules.stream()
                .filter(this::isCompletedSchedule)
                .count());
        response.setBaselineGoals(teamStrengthService.getBaselineGoals(effectiveCompetition));
        response.setScheduleDates(rangeSchedules.stream()
                .map(MatchSchedule::getMatchDate)
                .filter(java.util.Objects::nonNull)
                .map(LocalDate::toString)
                .distinct()
                .sorted()
                .toList());
        return response;
    }

    private boolean isWithinConfiguredBacktestRange(
            MatchSchedule schedule,
            boolean includePreviousEdition) {
        if (schedule == null || schedule.getCompetition() == null) {
            return false;
        }
        CompetitionBacktestPeriod period = resolveCompetitionBacktestPeriod(schedule.getCompetition());
        if (period == null) {
            return false;
        }
        return isWithinRecommendationBacktestRange(
                schedule,
                period.currentEndDate().plusDays(BACKTEST_MARKET_DATE_END_OFFSET_DAYS),
                includePreviousEdition);
    }

    List<MatchSchedule> deduplicateSchedules(List<MatchSchedule> schedules) {
        Map<String, MatchSchedule> schedulesByFixture = new LinkedHashMap<>();
        if (schedules == null) {
            return List.of();
        }
        for (MatchSchedule schedule : schedules) {
            if (schedule == null) {
                continue;
            }
            schedulesByFixture.merge(
                    buildScheduleFixtureKey(schedule),
                    schedule,
                    this::preferSchedule);
        }
        return new ArrayList<>(schedulesByFixture.values());
    }

    private String buildScheduleFixtureKey(MatchSchedule schedule) {
        return schedule.getCompetition()
                + "|" + schedule.getMatchDate()
                + "|" + canonicalFixtureTeamName(schedule, true)
                + "|" + canonicalFixtureTeamName(schedule, false);
    }

    private String canonicalFixtureTeamName(MatchSchedule schedule, boolean homeTeam) {
        String chineseName = homeTeam ? schedule.getHomeTeamCn() : schedule.getAwayTeamCn();
        String englishName = homeTeam ? schedule.getHomeTeamEn() : schedule.getAwayTeamEn();
        String source = chineseName == null || chineseName.isBlank() ? englishName : chineseName;
        return canonicalTeamName(ClubTeamNameTranslator.translate(schedule.getCompetition(), source));
    }

    private MatchSchedule preferSchedule(MatchSchedule current, MatchSchedule candidate) {
        return scheduleQuality(candidate) > scheduleQuality(current) ? candidate : current;
    }

    private int scheduleQuality(MatchSchedule schedule) {
        int quality = 0;
        if (schedule.getSportteryNormalOdds() != null || schedule.getSportteryHandicapOdds() != null) {
            quality += 4;
        }
        if (schedule.getSportteryMatchId() != null && !schedule.getSportteryMatchId().isBlank()) {
            quality += 2;
        }
        if (isCompletedSchedule(schedule)) {
            quality++;
        }
        return quality;
    }

    public ModelOverviewResponse refreshData() {
        return refreshData(Competition.WORLD_CUP);
    }

    public ModelOverviewResponse refreshData(Competition competition) {
        return refreshData(competition, null);
    }

    public ModelOverviewResponse refreshData(Competition competition, LocalDate date) {
        return refreshData(competition, date, null);
    }

    ModelOverviewResponse refreshData(
            Competition competition,
            LocalDate date,
            BiConsumer<Integer, String> progressConsumer) {
        notifyDataRefreshProgress(progressConsumer, 5, "正在读取体彩最近30天赛果");
        sportteryMarketSelectionService.forceRefresh(null);
        if (date != null && date.isBefore(ApplicationTime.today())) {
            notifyDataRefreshProgress(progressConsumer, 20, "正在更新所选日期的历史赔率");
            Competition selectedCompetition = competition == null ? Competition.WORLD_CUP : competition;
            sportteryMarketSelectionService.refreshHistoricalRange(date, date, Set.of(selectedCompetition));
        }
        notifyDataRefreshProgress(progressConsumer, 25, "体彩赛果已更新，正在刷新18类赛事赛程与补充数据");
        dataRepository.refreshSchedules(progressConsumer);
        notifyDataRefreshProgress(progressConsumer, 65, "赛程数据已更新，正在重建球队模型");
        teamStrengthService.rebuildModels();
        notifyDataRefreshProgress(progressConsumer, 90, "竞彩数据已刷新，正在加载赛事概览");
        ModelOverviewResponse response = overview(competition);
        notifyDataRefreshProgress(progressConsumer, 100, "数据更新完成");
        return response;
    }

    private void notifyDataRefreshProgress(
            BiConsumer<Integer, String> progressConsumer,
            int progress,
            String message) {
        if (progressConsumer != null) {
            progressConsumer.accept(progress, message);
        }
    }

    public List<HeadToHeadMatchResponse> queryHeadToHead(
            Competition competition,
            String matchId,
            Integer limit) {
        Competition effectiveCompetition = competition == null ? Competition.WORLD_CUP : competition;
        MatchSchedule target = findTargetSchedule(effectiveCompetition, matchId);
        if (target == null) {
            return List.of();
        }

        int resultLimit = limit == null ? 10 : Math.max(1, Math.min(50, limit));
        return queryMatchHistory(
                effectiveCompetition,
                target,
                (homeTeam, awayTeam) -> isRequestedHistoryMatch(
                        effectiveCompetition,
                        homeTeam,
                        awayTeam,
                        getScheduleComparisonTeamName(target, true),
                        getScheduleComparisonTeamName(target, false)),
                resultLimit);
    }

    public HeadToHeadOverviewResponse queryHeadToHeadOverview(
            Competition competition,
            String matchId,
            Integer limit) {
        HeadToHeadOverviewResponse overview = new HeadToHeadOverviewResponse();
        Competition effectiveCompetition = competition == null ? Competition.WORLD_CUP : competition;
        MatchSchedule target = findTargetSchedule(effectiveCompetition, matchId);
        if (target == null) {
            return overview;
        }

        int resultLimit = limit == null ? 15 : Math.max(1, Math.min(15, limit));
        String targetHomeTeam = getScheduleComparisonTeamName(target, true);
        String targetAwayTeam = getScheduleComparisonTeamName(target, false);
        String canonicalTargetHomeTeam = canonicalHistoryTeamName(effectiveCompetition, targetHomeTeam);
        String canonicalTargetAwayTeam = canonicalHistoryTeamName(effectiveCompetition, targetAwayTeam);
        List<HeadToHeadMatchResponse> relevantMatches = queryMatchHistory(
                effectiveCompetition,
                target,
                (homeTeam, awayTeam) -> includesAnyRequestedTeam(
                        effectiveCompetition,
                        homeTeam,
                        awayTeam,
                        canonicalTargetHomeTeam,
                        canonicalTargetAwayTeam),
                Integer.MAX_VALUE);
        overview.setHomeRecentMatches(filterMatchHistory(
                relevantMatches,
                effectiveCompetition,
                targetHomeTeam,
                null,
                resultLimit));
        overview.setHeadToHeadMatches(filterMatchHistory(
                relevantMatches,
                effectiveCompetition,
                targetHomeTeam,
                targetAwayTeam,
                resultLimit));
        overview.setAwayRecentMatches(filterMatchHistory(
                relevantMatches,
                effectiveCompetition,
                targetAwayTeam,
                null,
                resultLimit));
        return overview;
    }

    private MatchSchedule findTargetSchedule(Competition competition, String matchId) {
        if (matchId == null || matchId.isBlank()) {
            return null;
        }
        return dataRepository.getSchedules(competition).stream()
                .filter(schedule -> matchId.equals(schedule.getMatchId()))
                .findFirst()
                .orElse(null);
    }

    private List<HeadToHeadMatchResponse> queryMatchHistory(
            Competition competition,
            MatchSchedule target,
            BiPredicate<String, String> matchFilter,
            int resultLimit) {
        Map<String, HeadToHeadCandidate> matchesByFixture = new HashMap<>();
        for (MatchSchedule schedule : dataRepository.getSchedules()) {
            if (!isCompletedSchedule(schedule)
                    || !isScheduleBeforeTarget(schedule, target)
                    || !matchFilter.test(
                            getScheduleComparisonTeamName(schedule, true),
                            getScheduleComparisonTeamName(schedule, false))) {
                continue;
            }
            HeadToHeadMatchResponse response = toHeadToHeadResponse(schedule);
            matchesByFixture.putIfAbsent(buildHeadToHeadFixtureKey(
                    schedule.getMatchDate(),
                    response.getHomeTeamCn(),
                    response.getAwayTeamCn()), new HeadToHeadCandidate(response, true));
        }

        List<HistoricalMatch> historicalMatches = competition.isClubCompetition()
                ? dataRepository.getClubHistoricalMatches()
                : dataRepository.getHistoricalMatches();
        for (HistoricalMatch historicalMatch : historicalMatches) {
            if (historicalMatch.getMatchDate() == null
                    || target.getMatchDate() == null
                    || !historicalMatch.getMatchDate().isBefore(target.getMatchDate())
                    || !matchFilter.test(
                            historicalMatch.getHomeTeam(),
                            historicalMatch.getAwayTeam())) {
                continue;
            }
            HeadToHeadMatchResponse response = toHeadToHeadResponse(historicalMatch, target);
            matchesByFixture.put(buildHeadToHeadFixtureKey(
                    historicalMatch.getMatchDate(),
                    response.getHomeTeamCn(),
                    response.getAwayTeamCn()), new HeadToHeadCandidate(response, false));
        }

        return deduplicateAdjacentCrossSourceHistory(
                competition,
                new ArrayList<>(matchesByFixture.values())).stream()
                .map(HeadToHeadCandidate::match)
                .sorted(Comparator
                        .comparing(
                                HeadToHeadMatchResponse::getMatchDate,
                                Comparator.nullsLast(Comparator.reverseOrder()))
                        .thenComparing(
                                HeadToHeadMatchResponse::getKickoffTime,
                                Comparator.nullsLast(Comparator.reverseOrder())))
                .limit(resultLimit)
                .toList();
    }

    private List<HeadToHeadCandidate> deduplicateAdjacentCrossSourceHistory(
            Competition competition,
            List<HeadToHeadCandidate> candidates) {
        candidates.sort(Comparator.comparing(
                candidate -> candidate.match().getMatchDate(),
                Comparator.nullsLast(Comparator.naturalOrder())));
        List<HeadToHeadCandidate> result = new ArrayList<>();
        for (HeadToHeadCandidate candidate : candidates) {
            boolean duplicate = result.stream().anyMatch(existing ->
                    isAdjacentCrossSourceDuplicate(competition, existing, candidate));
            if (!duplicate) {
                result.add(candidate);
            }
        }
        return result;
    }

    private boolean isAdjacentCrossSourceDuplicate(
            Competition competition,
            HeadToHeadCandidate leftCandidate,
            HeadToHeadCandidate rightCandidate) {
        if (leftCandidate.runtimeSchedule() == rightCandidate.runtimeSchedule()) {
            return false;
        }
        HeadToHeadMatchResponse left = leftCandidate.match();
        HeadToHeadMatchResponse right = rightCandidate.match();
        if (left.getMatchDate() == null
                || right.getMatchDate() == null
                || Math.abs(left.getMatchDate().toEpochDay() - right.getMatchDate().toEpochDay()) > 1
                || !Objects.equals(left.getMatchTypeName(), right.getMatchTypeName())) {
            return false;
        }

        boolean directTeams = canonicalHistoryTeamName(competition, left.getHomeTeamCn())
                .equals(canonicalHistoryTeamName(competition, right.getHomeTeamCn()))
                && canonicalHistoryTeamName(competition, left.getAwayTeamCn())
                .equals(canonicalHistoryTeamName(competition, right.getAwayTeamCn()));
        boolean reversedTeams = canonicalHistoryTeamName(competition, left.getHomeTeamCn())
                .equals(canonicalHistoryTeamName(competition, right.getAwayTeamCn()))
                && canonicalHistoryTeamName(competition, left.getAwayTeamCn())
                .equals(canonicalHistoryTeamName(competition, right.getHomeTeamCn()));
        boolean directResult = Objects.equals(left.getHomeScore(), right.getHomeScore())
                && Objects.equals(left.getAwayScore(), right.getAwayScore());
        boolean reversedResult = Objects.equals(left.getHomeScore(), right.getAwayScore())
                && Objects.equals(left.getAwayScore(), right.getHomeScore());
        return directTeams && directResult || reversedTeams && reversedResult;
    }

    private List<HeadToHeadMatchResponse> filterMatchHistory(
            List<HeadToHeadMatchResponse> matches,
            Competition competition,
            String targetTeam,
            String targetOpponent,
            int resultLimit) {
        return matches.stream()
                .filter(match -> isRequestedHistoryMatch(
                        competition,
                        match.getHomeTeamCn(),
                        match.getAwayTeamCn(),
                        targetTeam,
                        targetOpponent))
                .limit(resultLimit)
                .toList();
    }

    private boolean includesAnyRequestedTeam(
            Competition competition,
            String homeTeam,
            String awayTeam,
            String canonicalFirstTargetTeam,
            String canonicalSecondTargetTeam) {
        String home = canonicalHistoryTeamName(competition, homeTeam);
        String away = canonicalHistoryTeamName(competition, awayTeam);
        return home.equals(canonicalFirstTargetTeam)
                || away.equals(canonicalFirstTargetTeam)
                || home.equals(canonicalSecondTargetTeam)
                || away.equals(canonicalSecondTargetTeam);
    }

    private boolean isRequestedHistoryMatch(
            Competition competition,
            String homeTeam,
            String awayTeam,
            String targetTeam,
            String targetOpponent) {
        if (targetOpponent == null || targetOpponent.isBlank()) {
            String requestedTeam = canonicalHistoryTeamName(competition, targetTeam);
            return canonicalHistoryTeamName(competition, homeTeam).equals(requestedTeam)
                    || canonicalHistoryTeamName(competition, awayTeam).equals(requestedTeam);
        }
        return isSameTeamPair(competition, homeTeam, awayTeam, targetTeam, targetOpponent);
    }

    private boolean isCompletedSchedule(MatchSchedule schedule) {
        return "COMPLETED".equalsIgnoreCase(schedule.getStatus())
                && schedule.getHomeScore() != null
                && schedule.getAwayScore() != null;
    }

    private boolean isScheduleBeforeTarget(MatchSchedule schedule, MatchSchedule target) {
        if (schedule.getMatchDate() == null || target.getMatchDate() == null) {
            return false;
        }
        int dateComparison = schedule.getMatchDate().compareTo(target.getMatchDate());
        if (dateComparison != 0) {
            return dateComparison < 0;
        }
        LocalTime scheduleTime = schedule.getKickoffTime() == null ? LocalTime.MIN : schedule.getKickoffTime();
        LocalTime targetTime = target.getKickoffTime() == null ? LocalTime.MIN : target.getKickoffTime();
        return scheduleTime.isBefore(targetTime);
    }

    private boolean isSameTeamPair(
            Competition competition,
            String homeTeam,
            String awayTeam,
            String targetHomeTeam,
            String targetAwayTeam) {
        String home = canonicalHistoryTeamName(competition, homeTeam);
        String away = canonicalHistoryTeamName(competition, awayTeam);
        String targetHome = canonicalHistoryTeamName(competition, targetHomeTeam);
        String targetAway = canonicalHistoryTeamName(competition, targetAwayTeam);
        return home.equals(targetHome) && away.equals(targetAway)
                || home.equals(targetAway) && away.equals(targetHome);
    }

    private String canonicalHistoryTeamName(Competition competition, String teamName) {
        return canonicalTeamName(ClubTeamNameTranslator.translate(competition, teamName));
    }

    private HeadToHeadMatchResponse toHeadToHeadResponse(MatchSchedule schedule) {
        HistoricalMatchType matchType = HistoricalMatchType.fromCompetition(schedule.getCompetition());
        HeadToHeadMatchResponse response = new HeadToHeadMatchResponse();
        response.setMatchDate(schedule.getMatchDate());
        response.setKickoffTime(schedule.getKickoffTime());
        response.setCompetitionName(buildHeadToHeadCompetitionName(schedule));
        response.setMatchTypeName(matchType.getDisplayName());
        response.setModelWeight(matchType.getModelWeight());
        response.setHomeTeamCn(resolveDisplayTeamName(schedule, true));
        response.setAwayTeamCn(resolveDisplayTeamName(schedule, false));
        response.setHomeScore(schedule.getHomeScore());
        response.setAwayScore(schedule.getAwayScore());
        response.setNeutral(schedule.isNeutral());
        return response;
    }

    private HeadToHeadMatchResponse toHeadToHeadResponse(HistoricalMatch historicalMatch, MatchSchedule target) {
        HeadToHeadMatchResponse response = new HeadToHeadMatchResponse();
        response.setMatchDate(historicalMatch.getMatchDate());
        response.setCompetitionName(historicalMatch.getSourceCompetition());
        response.setMatchTypeName(historicalMatch.getMatchType().getDisplayName());
        response.setModelWeight(historicalMatch.getMatchType().getModelWeight());
        response.setHomeTeamCn(resolveHistoricalTeamName(historicalMatch.getHomeTeam(), target));
        response.setAwayTeamCn(resolveHistoricalTeamName(historicalMatch.getAwayTeam(), target));
        response.setHomeScore(historicalMatch.getHomeScore());
        response.setAwayScore(historicalMatch.getAwayScore());
        response.setNeutral(historicalMatch.isNeutral());
        return response;
    }

    private String buildHeadToHeadCompetitionName(MatchSchedule schedule) {
        String competitionName = schedule.getCompetition().getDisplayName();
        String groupName = schedule.getGroupName();
        if (groupName == null || groupName.isBlank() || competitionName.equals(groupName)) {
            return competitionName;
        }
        return competitionName + " · " + groupName;
    }

    private String resolveHistoricalTeamName(String teamName, MatchSchedule target) {
        String mappedTeamName = ClubTeamNameTranslator.translate(target.getCompetition(), teamName);
        String canonicalName = canonicalTeamName(mappedTeamName);
        if (canonicalName.equals(canonicalTeamName(getScheduleComparisonTeamName(target, true)))) {
            return resolveDisplayTeamName(target, true);
        }
        if (canonicalName.equals(canonicalTeamName(getScheduleComparisonTeamName(target, false)))) {
            return resolveDisplayTeamName(target, false);
        }
        return mappedTeamName;
    }

    private String getScheduleComparisonTeamName(MatchSchedule schedule, boolean homeTeam) {
        String chineseName = homeTeam ? schedule.getHomeTeamCn() : schedule.getAwayTeamCn();
        if (chineseName != null && !chineseName.isBlank()) {
            return chineseName;
        }
        return homeTeam ? schedule.getHomeTeamEn() : schedule.getAwayTeamEn();
    }

    private String buildHeadToHeadFixtureKey(
            LocalDate matchDate,
            String homeTeamName,
            String awayTeamName) {
        String homeTeam = canonicalTeamName(homeTeamName);
        String awayTeam = canonicalTeamName(awayTeamName);
        if (homeTeam.compareTo(awayTeam) <= 0) {
            return matchDate + "|" + homeTeam + "|" + awayTeam;
        }
        return matchDate + "|" + awayTeam + "|" + homeTeam;
    }

    private String canonicalTeamName(String teamName) {
        String source = teamName == null ? "" : teamName.trim();
        String normalized = Normalizer.normalize(source, Normalizer.Form.NFD)
                .replaceAll("\\p{M}", "")
                .toLowerCase(Locale.ROOT)
                .replaceAll("[^\\p{L}\\p{N}]", "");
        return normalized;
    }

    private MatchPredictionResponse predict(
            MatchSchedule schedule,
            int simulationCount,
            LocalDate predictionDate,
            Double hostTeamGoalFactor,
            Double seedTeamGoalFactor,
            Double homeTeamGoalFactor,
            double effectiveHandicapSmoothingFactor,
            Double officialMatchWeight,
            Double internationalFriendlyWeight,
            Double clubFriendlyWeight) {
        TeamStrengthService.AdjustedExpectedGoals preMatchExpectedGoals = teamStrengthService.calculatePreTournamentExpectedGoals(
                schedule,
                hostTeamGoalFactor,
                seedTeamGoalFactor,
                homeTeamGoalFactor,
                officialMatchWeight,
                internationalFriendlyWeight,
                clubFriendlyWeight);
        SimulationCounter preMatchCounter = runMonteCarlo(schedule, preMatchExpectedGoals, simulationCount, effectiveHandicapSmoothingFactor);
        TeamStrengthService.AdjustedExpectedGoals postMatchExpectedGoals = teamStrengthService.calculateCurrentExpectedGoals(
                schedule,
                predictionDate,
                hostTeamGoalFactor,
                seedTeamGoalFactor,
                homeTeamGoalFactor,
                officialMatchWeight,
                internationalFriendlyWeight,
                clubFriendlyWeight);
        SimulationCounter postMatchCounter = runMonteCarlo(schedule, postMatchExpectedGoals, simulationCount, effectiveHandicapSmoothingFactor);
        MatchPredictionResponse response = new MatchPredictionResponse();
        response.setCompetition(schedule.getCompetition().getDisplayCompetition());
        response.setCompetitionName(schedule.getCompetition().getDisplayName());
        response.setMatchId(schedule.getMatchId());
        response.setMatchDate(schedule.getMatchDate());
        response.setKickoffTime(schedule.getKickoffTime());
        response.setGroupName(schedule.getGroupName());
        response.setHomeTeamCn(resolveDisplayTeamName(schedule, true));
        response.setAwayTeamCn(resolveDisplayTeamName(schedule, false));
        response.setHomeTeamEn(schedule.getHomeTeamEn());
        response.setAwayTeamEn(schedule.getAwayTeamEn());
        response.setVenue(schedule.getVenue());
        response.setStatus(toChineseStatus(schedule.getStatus()));
        response.setScoreText(buildScoreText(schedule));
        response.setSportteryMatchId(schedule.getSportteryMatchId());
        response.setSportteryMatchNumber(schedule.getSportteryMatchNumber());
        response.setSportteryNormalAvailable(schedule.getSportteryNormalAvailable());
        response.setSportteryHandicap(schedule.getSportteryHandicap());
        response.setSportteryNormalOdds(schedule.getSportteryNormalOdds());
        response.setSportteryHandicapOdds(schedule.getSportteryHandicapOdds());
        response.setSportteryTotalGoalsOdds(schedule.getSportteryTotalGoalsOdds());
        response.setSimulations(simulationCount);
        response.setExpectedHomeGoals(round(preMatchExpectedGoals.getHomeGoals(), 2));
        response.setExpectedAwayGoals(round(preMatchExpectedGoals.getAwayGoals(), 2));
        ThreeWayProbability preMatchProbability = preMatchCounter.toNormalProbability(simulationCount);
        response.setNormalProbability(preMatchProbability);
        response.setHandicapProbabilities(preMatchCounter.toHandicapProbabilities(simulationCount, preMatchProbability));
        response.setTotalGoalsProbabilities(preMatchCounter.toTopTotalGoalsProbabilities(simulationCount));
        response.setSportteryTotalGoalsProbabilities(
                preMatchCounter.toSportteryTotalGoalsProbabilities(simulationCount));
        response.setScoreProbabilities(preMatchCounter.toTopScoreProbabilities(simulationCount));
        response.setAdjustedExpectedHomeGoals(round(postMatchExpectedGoals.getHomeGoals(), 2));
        response.setAdjustedExpectedAwayGoals(round(postMatchExpectedGoals.getAwayGoals(), 2));
        ThreeWayProbability postMatchProbability = postMatchCounter.toNormalProbability(simulationCount);
        response.setAdjustedNormalProbability(postMatchProbability);
        response.setAdjustedHandicapProbabilities(postMatchCounter.toHandicapProbabilities(simulationCount, postMatchProbability));
        response.setAdjustedTotalGoalsProbabilities(postMatchCounter.toTopTotalGoalsProbabilities(simulationCount));
        response.setAdjustedSportteryTotalGoalsProbabilities(
                postMatchCounter.toSportteryTotalGoalsProbabilities(simulationCount));
        response.setAdjustedScoreProbabilities(postMatchCounter.toTopScoreProbabilities(simulationCount));
        response.setCorrectionMatchCount(postMatchExpectedGoals.getCorrectionMatchCount());
        response.setModelRemark(buildModelRemark(schedule));
        return response;
    }

    String resolveDisplayTeamName(MatchSchedule schedule, boolean homeTeam) {
        String sportteryName = homeTeam
                ? schedule.getSportteryHomeTeamName()
                : schedule.getSportteryAwayTeamName();
        if (sportteryName != null && !sportteryName.isBlank()) {
            return ClubTeamNameTranslator.translate(schedule.getCompetition(), sportteryName);
        }
        String chineseName = homeTeam ? schedule.getHomeTeamCn() : schedule.getAwayTeamCn();
        String englishName = homeTeam ? schedule.getHomeTeamEn() : schedule.getAwayTeamEn();
        String source = chineseName == null || chineseName.isBlank() ? englishName : chineseName;
        return ClubTeamNameTranslator.translate(schedule.getCompetition(), source);
    }

    private SimulationCounter runMonteCarlo(MatchSchedule schedule, TeamStrengthService.ExpectedGoals expectedGoals, int simulationCount, double effectiveHandicapSmoothingFactor) {
        int[][] scores = simulateScores(schedule, expectedGoals, simulationCount);
        return new SimulationCounter(scores, effectiveHandicapSmoothingFactor);
    }

    private int[][] simulateScores(MatchSchedule schedule, TeamStrengthService.ExpectedGoals expectedGoals, int simulationCount) {
        SplittableRandom random = new SplittableRandom(buildSeed(schedule, expectedGoals, simulationCount));
        var homeSampler = new PoissonRandom.Sampler(expectedGoals.getHomeGoals());
        var awaySampler = new PoissonRandom.Sampler(expectedGoals.getAwayGoals());
        int[][] scores = new int[16][16];
        for (int i = 0; i < simulationCount; i++) {
            int homeGoals = homeSampler.next(random);
            int awayGoals = awaySampler.next(random);
            if (homeGoals >= scores.length) {
                scores = Arrays.copyOf(scores, homeGoals + 1);
            }
            int[] row = scores[homeGoals];
            if (row == null || awayGoals >= row.length) {
                row = row == null ? new int[awayGoals + 1] : Arrays.copyOf(row, awayGoals + 1);
                scores[homeGoals] = row;
            }
            row[awayGoals]++;
        }
        return scores;
    }

    private List<ScoreProbability> toTopScoreProbabilities(int[][] scores, int simulationCount, int limit) {
        List<ScoreCount> frequencies = new ArrayList<>();
        forEachScore(scores, (home, away, count) -> frequencies.add(new ScoreCount(home, away, count)));
        return frequencies.stream()
                .sorted(Comparator.comparingInt(ScoreCount::count).reversed()
                        .thenComparingInt(score -> score.homeScore() + score.awayScore())
                        .thenComparingInt(ScoreCount::homeScore))
                .limit(limit)
                .map(score -> new ScoreProbability(score.homeScore(), score.awayScore(),
                        round(score.count() * 100.0D / simulationCount, 2)))
                .toList();
    }

    private void forEachScore(int[][] scores, ScoreCountConsumer consumer) {
        for (int home = 0; home < scores.length; home++) {
            int[] row = scores[home];
            if (row == null) {
                continue;
            }
            for (int away = 0; away < row.length; away++) {
                if (row[away] > 0) {
                    consumer.accept(home, away, row[away]);
                }
            }
        }
    }

    private int normalizeSimulationCount(Integer simulations) {
        if (simulations == null) {
            return defaultSimulationCount;
        }
        return Math.max(1000, Math.min(500000, simulations));
    }

    private double normalizeHandicapSmoothingFactor(Double value) {
        if (value == null || !Double.isFinite(value)) {
            double factor = Math.max(0.0D, handicapSmoothingFactor);
            double maxWeight = Math.max(0.0D, Math.min(0.8D, handicapMaxSmoothing));
            return Math.min(maxWeight, factor);
        }
        return Math.max(0.0D, Math.min(0.8D, value));
    }

    private long buildSeed(MatchSchedule schedule, TeamStrengthService.ExpectedGoals expectedGoals, int simulationCount) {
        long seed = 1125899906842597L;
        seed = seed * 31 + schedule.getMatchId().hashCode();
        seed = seed * 31 + Double.valueOf(expectedGoals.getHomeGoals()).hashCode();
        seed = seed * 31 + Double.valueOf(expectedGoals.getAwayGoals()).hashCode();
        seed = seed * 31 + simulationCount;
        return seed;
    }

    private String toChineseStatus(String status) {
        if ("COMPLETED".equalsIgnoreCase(status)) {
            return "已完赛";
        }
        if ("LIVE".equalsIgnoreCase(status)) {
            return "进行中";
        }
        return "未开赛";
    }

    private String buildScoreText(MatchSchedule schedule) {
        if (schedule.getHomeScore() == null || schedule.getAwayScore() == null) {
            if ("COMPLETED".equalsIgnoreCase(schedule.getStatus())) {
                return "常规时间比分暂无";
            }
            return "未开赛";
        }
        return schedule.getHomeScore() + " - " + schedule.getAwayScore();
    }

    private String buildModelRemark(MatchSchedule schedule) {
        if ("COMPLETED".equalsIgnoreCase(schedule.getStatus())) {
            return "该场已完赛，页面展示的是模型概率口径，实际比分以赛程数据为准";
        }
        return "概率由历史战绩强度、泊松进球分布和蒙特卡洛模拟生成，仅作数据分析参考";
    }

    private double round(double value, int scale) {
        return BigDecimal.valueOf(value).setScale(scale, RoundingMode.HALF_UP).doubleValue();
    }

    private class SimulationCounter {

        private final double effectiveHandicapSmoothingFactor;

        private final int[][] scores;

        private int win;

        private int draw;

        private int lose;

        private final Map<Integer, Integer> totalGoalsCounters = new HashMap<>();

        private final List<HandicapCounter> handicapCounters = new ArrayList<>();

        private SimulationCounter(int[][] scores, double effectiveHandicapSmoothingFactor) {
            this.scores = scores;
            this.effectiveHandicapSmoothingFactor = effectiveHandicapSmoothingFactor;
            for (int handicap : HANDICAPS) {
                handicapCounters.add(new HandicapCounter(handicap));
            }
            forEachScore(scores, this::addScore);
        }

        private void addScore(int homeGoals, int awayGoals, int count) {
            totalGoalsCounters.merge(homeGoals + awayGoals, count, Integer::sum);
            if (homeGoals > awayGoals) {
                win += count;
            } else if (homeGoals == awayGoals) {
                draw += count;
            } else {
                lose += count;
            }
            for (HandicapCounter counter : handicapCounters) {
                int adjustedHomeGoals = homeGoals + counter.handicap;
                if (adjustedHomeGoals > awayGoals) {
                    counter.win += count;
                } else if (adjustedHomeGoals == awayGoals) {
                    counter.draw += count;
                } else {
                    counter.lose += count;
                }
            }
        }

        private List<ScoreProbability> toTopScoreProbabilities(int simulationCount) {
            return PredictionService.this.toTopScoreProbabilities(scores, simulationCount, 4);
        }

        private List<TotalGoalsProbability> toTopTotalGoalsProbabilities(int simulationCount) {
            return totalGoalsCounters.entrySet()
                    .stream()
                    .sorted((left, right) -> {
                        int countCompare = Integer.compare(right.getValue(), left.getValue());
                        if (countCompare != 0) {
                            return countCompare;
                        }
                        return Integer.compare(left.getKey(), right.getKey());
                    })
                    .limit(3)
                    .map(entry -> new TotalGoalsProbability(
                            entry.getKey(),
                            roundPercent(entry.getValue() * 100.0D / simulationCount)))
                    .toList();
        }

        private List<TotalGoalsProbability> toSportteryTotalGoalsProbabilities(int simulationCount) {
            int sevenPlusCount = totalGoalsCounters.entrySet().stream()
                    .filter(entry -> entry.getKey() >= 7)
                    .mapToInt(Map.Entry::getValue)
                    .sum();
            List<TotalGoalsProbability> probabilities = new ArrayList<>();
            for (int totalGoals = 0; totalGoals <= 6; totalGoals++) {
                int count = totalGoalsCounters.getOrDefault(totalGoals, 0);
                probabilities.add(new TotalGoalsProbability(
                        totalGoals,
                        roundPercent(count * 100.0D / simulationCount)));
            }
            probabilities.add(new TotalGoalsProbability(
                    7,
                    roundPercent(sevenPlusCount * 100.0D / simulationCount)));
            return probabilities;
        }

        private ThreeWayProbability toNormalProbability(int simulationCount) {
            return toProbability(win, draw, lose, simulationCount);
        }

        private List<HandicapProbability> toHandicapProbabilities(int simulationCount, ThreeWayProbability normalProbability) {
            List<HandicapProbability> probabilities = new ArrayList<>();
            for (HandicapCounter counter : handicapCounters) {
                HandicapProbability probability = new HandicapProbability();
                ThreeWayProbability rawProbability = toProbability(counter.win, counter.draw, counter.lose, simulationCount);
                probability.setHandicap(counter.handicap);
                probability.setHandicapName(toHandicapName(counter.handicap));
                probability.setProbability(smoothHandicapProbability(rawProbability, normalProbability, counter.handicap));
                probabilities.add(probability);
            }
            return probabilities;
        }

        private ThreeWayProbability smoothHandicapProbability(ThreeWayProbability rawProbability, ThreeWayProbability normalProbability, int handicap) {
            double smoothingWeight = calculateHandicapSmoothingWeight(handicap);
            if (smoothingWeight <= 0) {
                return rawProbability;
            }
            double rawWeight = 1.0D - smoothingWeight;
            double win = rawProbability.getWin() * rawWeight + normalProbability.getWin() * smoothingWeight;
            double draw = rawProbability.getDraw() * rawWeight + normalProbability.getDraw() * smoothingWeight;
            double lose = rawProbability.getLose() * rawWeight + normalProbability.getLose() * smoothingWeight;
            return toRoundedProbabilityFromPercent(win, draw, lose);
        }

        private double calculateHandicapSmoothingWeight(int handicap) {
            if (handicap == 0) {
                return 0.0D;
            }
            return effectiveHandicapSmoothingFactor;
        }

        private ThreeWayProbability toProbability(int win, int draw, int lose, int simulationCount) {
            return toRoundedProbabilityFromPercent(
                    win * 100.0D / simulationCount,
                    draw * 100.0D / simulationCount,
                    lose * 100.0D / simulationCount
            );
        }

        private ThreeWayProbability toRoundedProbabilityFromPercent(double win, double draw, double lose) {
            double total = win + draw + lose;
            if (total <= 0) {
                return new ThreeWayProbability(0.0D, 0.0D, 0.0D);
            }
            double roundedWin = roundPercent(win * 100.0D / total);
            double roundedDraw = roundPercent(draw * 100.0D / total);
            double roundedLose = roundPercent(Math.max(0.0D, 100.0D - roundedWin - roundedDraw));
            return new ThreeWayProbability(roundedWin, roundedDraw, roundedLose);
        }

        private double roundPercent(double value) {
            return BigDecimal.valueOf(value).setScale(2, RoundingMode.HALF_UP).doubleValue();
        }

        private String toHandicapName(int handicap) {
            if (handicap < 0) {
                return "主队让" + Math.abs(handicap) + "球";
            }
            return "主队受让" + handicap + "球";
        }

    }

    record CompetitionBacktestPeriod(
            LocalDate previousStartDate,
            LocalDate previousEndDate,
            LocalDate currentStartDate,
            LocalDate currentEndDate) {

        CompetitionBacktestPeriod {
            if (previousStartDate.isAfter(previousEndDate)
                    || currentStartDate.isAfter(currentEndDate)
                    || !previousEndDate.isBefore(currentStartDate)) {
                throw new IllegalArgumentException("Invalid competition backtest period");
            }
        }

    }

    private record HeadToHeadCandidate(
            HeadToHeadMatchResponse match,
            boolean runtimeSchedule) {

    }

    private static class HandicapCounter {

        private final int handicap;

        private int win;

        private int draw;

        private int lose;

        private HandicapCounter(int handicap) {
            this.handicap = handicap;
        }

    }

    private record ScoreCount(int homeScore, int awayScore, int count) {

    }

    @FunctionalInterface
    private interface ScoreCountConsumer {

        void accept(int homeGoals, int awayGoals, int count);

    }

}
