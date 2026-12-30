export const VALID_PREFERENCES = ['fastest', 'shortest', 'reliable'];

/**
 * Compute winner route IDs for each of the three criteria so users can inspect
 * objective trade-offs without overriding their chosen preference.
 */
function findWinners(routes) {
  if (!routes.length) {
    return { fastestId: null, shortestId: null, reliableId: null };
  }
  const byFastest = [...routes].sort(
    (a, b) =>
      a.predictedTravelTimeMin - b.predictedTravelTimeMin ||
      b.onTimeProbability - a.onTimeProbability ||
      a.distanceKm - b.distanceKm
  );
  const byShortest = [...routes].sort(
    (a, b) =>
      a.distanceKm - b.distanceKm ||
      a.predictedTravelTimeMin - b.predictedTravelTimeMin ||
      b.onTimeProbability - a.onTimeProbability
  );
  const byReliable = [...routes].sort(
    (a, b) =>
      b.onTimeProbability - a.onTimeProbability ||
      a.predictedTravelTimeMin - b.predictedTravelTimeMin ||
      a.distanceKm - b.distanceKm
  );
  return {
    fastestId: byFastest[0].routeId,
    shortestId: byShortest[0].routeId,
    reliableId: byReliable[0].routeId,
  };
}

/**
 * Strictly rank candidate routes according to the user's selected preference.
 * Never replaces the user's choice with another preference; instead returns an
 * advisory deadlineRiskWarning when appropriate.
 */
export function rankRoutes(routes, preference) {
  if (!VALID_PREFERENCES.includes(preference)) {
    const err = new Error('Please select a valid route preference: fastest, shortest, or reliable.');
    err.statusCode = 400;
    throw err;
  }

  const winners = findWinners(routes);
  const sorted = [...routes].sort((a, b) => {
    if (preference === 'fastest') {
      return (
        a.predictedTravelTimeMin - b.predictedTravelTimeMin ||
        b.onTimeProbability - a.onTimeProbability ||
        a.distanceKm - b.distanceKm
      );
    }
    if (preference === 'shortest') {
      return (
        a.distanceKm - b.distanceKm ||
        a.predictedTravelTimeMin - b.predictedTravelTimeMin ||
        b.onTimeProbability - a.onTimeProbability
      );
    }
    // reliable
    return (
      b.onTimeProbability - a.onTimeProbability ||
      a.predictedTravelTimeMin - b.predictedTravelTimeMin ||
      a.distanceKm - b.distanceKm
    );
  });

  const mostReliableRoute = routes.find((r) => r.routeId === winners.reliableId) || null;
  const topRoute = sorted[0] || null;

  let deadlineRiskWarning = null;
  if (topRoute) {
    const prob = topRoute.onTimeProbability;
    const isRisky = prob < 75 || topRoute.deadlineBufferMin < 0;
    const betterAlt =
      mostReliableRoute &&
      mostReliableRoute.routeId !== topRoute.routeId &&
      mostReliableRoute.onTimeProbability - prob >= 5;

    if (preference === 'fastest' && (isRisky || betterAlt)) {
      const reasons = [];
      if (topRoute.deadlineBufferMin < 0) {
        reasons.push(
          `Estimated arrival is ${Math.abs(topRoute.deadlineBufferMin).toFixed(1)} min past your deadline`
        );
      } else if (prob < 75) {
        reasons.push(`On-time arrival probability is only ${prob.toFixed(1)}%`);
      }
      if (topRoute.hasRoadClosure) {
        reasons.push('a road closure alert is reported on this route');
      }
      if (betterAlt) {
        reasons.push(
          `the Most Reliable route offers ${mostReliableRoute.onTimeProbability.toFixed(1)}% on-time probability (+${(
            mostReliableRoute.onTimeProbability - prob
          ).toFixed(1)}%)`
        );
      }
      deadlineRiskWarning = {
        severity: prob < 50 || topRoute.deadlineBufferMin < 0 ? 'high' : 'moderate',
        title: 'Deadline Risk Warning (Fastest Route Kept)',
        message: `Keeping your selected Fastest Route. ${reasons.join('; ')}.`,
        recommendedRouteId: betterAlt ? mostReliableRoute.routeId : null,
        recommendedReliabilityPct: betterAlt ? mostReliableRoute.onTimeProbability : null,
      };
    } else if (preference === 'shortest' && (isRisky || betterAlt)) {
      const parts = [];
      if (topRoute.deadlineBufferMin < 0) {
        parts.push(
          `Estimated arrival is ${Math.abs(topRoute.deadlineBufferMin).toFixed(1)} min past your deadline`
        );
      } else if (prob < 75) {
        parts.push(`On-time arrival probability is ${prob.toFixed(1)}%`);
      }
      if (betterAlt) {
        parts.push(
          `the Most Reliable route reaches ${mostReliableRoute.onTimeProbability.toFixed(1)}% on-time probability`
        );
      }
      deadlineRiskWarning = {
        severity: prob < 50 || topRoute.deadlineBufferMin < 0 ? 'high' : 'moderate',
        title: 'Deadline Risk Advisory (Shortest Route Kept)',
        message: `Keeping your selected Shortest Route. ${parts.join('; ')}.`,
        recommendedRouteId: betterAlt ? mostReliableRoute.routeId : null,
        recommendedReliabilityPct: betterAlt ? mostReliableRoute.onTimeProbability : null,
      };
    } else if (preference === 'reliable' && isRisky) {
      deadlineRiskWarning = {
        severity: prob < 50 || topRoute.deadlineBufferMin < 0 ? 'high' : 'moderate',
        title: 'Tight Arrival Deadline',
        message: `Even the most reliable available route currently has a ${prob.toFixed(
          1
        )}% probability of arriving before your deadline. Consider leaving earlier if possible.`,
        recommendedRouteId: null,
        recommendedReliabilityPct: null,
      };
    }
  }

  const rankedRoutes = sorted.map((route, idx) => {
    const badges = [];
    if (route.routeId === winners.fastestId) badges.push('Fastest');
    if (route.routeId === winners.shortestId) badges.push('Shortest');
    if (route.routeId === winners.reliableId) badges.push('Most Reliable');

    return {
      ...route,
      rank: idx + 1,
      isBestMatch: idx === 0,
      badges,
    };
  });

  return {
    preference,
    bestRouteId: rankedRoutes[0]?.routeId || null,
    winners,
    deadlineRiskWarning,
    routes: rankedRoutes,
  };
}
