package com.penguinmilk.backend.order.dto;

import com.penguinmilk.backend.company.Company;

/** openapi {@code CompanyRef}. */
public record CompanyRef(long id, String market, String code, String name, String industry, String currency) {

    public static CompanyRef of(Company c) {
        return new CompanyRef(c.getId(), c.getMarket(), c.getCode(), c.getName(), c.getIndustry(), c.getCurrency());
    }
}
