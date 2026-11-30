# Obwody prądu stałego

## Prawo Ohma

Napięcie na rezystorze jest proporcjonalne do prądu:

$$U = R \cdot I$$

## Prawa Kirchhoffa

- **I prawo (prądowe):** suma prądów w węźle jest równa zeru, $\sum_k I_k = 0$. Wynika z zasady zachowania ładunku.
- **II prawo (napięciowe):** suma napięć w oczku jest równa zeru, $\sum_k U_k = 0$. Wynika z zasady zachowania energii.

## Łączenie rezystorów

| Połączenie | Rezystancja zastępcza | Co jest wspólne |
|---|---|---|
| szeregowe | $R_z = R_1 + R_2 + \dots$ | prąd |
| równoległe | $\frac{1}{R_z} = \frac{1}{R_1} + \frac{1}{R_2} + \dots$ | napięcie |

Dla dwóch rezystorów równolegle: $R_z = \dfrac{R_1 R_2}{R_1 + R_2}$.

## Dzielnik napięcia

![Dzielnik napięcia](assets/dzielnik-wzorzec.svg)

$$U_2 = U \cdot \frac{R_2}{R_1 + R_2}$$

Wzór obowiązuje, gdy wyjście dzielnika nie jest obciążone (prąd wyjściowy jest pomijalnie mały).
